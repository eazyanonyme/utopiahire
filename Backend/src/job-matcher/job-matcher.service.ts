import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { AxiosResponse } from 'axios';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { JobSearchLog, JobSearchLogDocument } from './schemas/job-search-log.schema';
import { CVAnalysisLog, CVAnalysisLogDocument } from './schemas/cv-analysis-log.schema';
import { JobSearch, JobSearchDocument } from '../schema/job-search.schema';

const PY_BASE = process.env.PY_BACKEND_BASE_URL || 'http://127.0.0.1:8000';

@Injectable()
export class JobMatcherService {
  constructor(
    private readonly http: HttpService,
    @InjectModel(JobSearchLog.name) private jobLogModel: Model<JobSearchLogDocument>,
    @InjectModel(CVAnalysisLog.name) private cvLogModel: Model<CVAnalysisLogDocument>,
    @InjectModel(JobSearch.name) private jobSearchModel: Model<JobSearchDocument>,
  ) {}

  async proxyAnalyzeCv(body: { resume_text: string }, userId?: string): Promise<any> {
    const url = `${PY_BASE}/job_matcher/analyze_cv`;
    const resp = await firstValueFrom(this.http.post(url, body));
    const data = resp.data;

    await this.cvLogModel.create({
      resumeHash: String(body?.resume_text?.length || ''),
      skillsCount: (data?.analysis?.skills || []).length,
      experience_years: data?.analysis?.experience_years,
      skills: data?.analysis?.skills,
      job_keywords: data?.analysis?.job_keywords,
    });

    // Store the CV analysis for later use in job search
    if (userId && data?.analysis) {
      // Store in a temporary cache or session
      // We'll pass this to the search_jobs endpoint
      this.cachedCvAnalysis.set(userId, {
        analysis: data.analysis,
        timestamp: Date.now(),
      });
    }

    return data;
  }

  private cachedCvAnalysis = new Map<string, { analysis: any; timestamp: number }>();

  private getCachedCvAnalysis(userId: string): any {
    const cached = this.cachedCvAnalysis.get(userId);
    // Return if less than 1 hour old
    if (cached && Date.now() - cached.timestamp < 3600000) {
      return cached.analysis;
    }
    return null;
  }

  async proxySearchJobs(
    params: { keywords: string; location?: string; max_jobs?: string; region?: string; remote_ok?: string; currency?: string },
    userId?: string,
    cvAnalysis?: any
  ): Promise<any> {
    const url = `${PY_BASE}/job_matcher/search_jobs`;
    try {
      const resp: AxiosResponse = await firstValueFrom(this.http.post(url, params));
      const data = resp.data;

      // Log the search
      await this.jobLogModel.create({
        keywords: params.keywords,
        location: params.location,
        region: params.region,
        remote_ok: String(params.remote_ok ?? 'false') === 'true',
        currency: params.currency,
        max_jobs: Number(params.max_jobs ?? '30'),
        total_found: data?.total_found,
      });

      // Save full search to MongoDB
      if (userId && data.success && data.jobs) {
        // Use provided CV analysis or get from cache
        const finalCvAnalysis = cvAnalysis || this.getCachedCvAnalysis(userId);
        
        const jobSearch = new this.jobSearchModel({
          userId,
          keywords: params.keywords,
          location: params.location,
          region: params.region,
          remoteOnly: String(params.remote_ok ?? 'false') === 'true',
          currency: params.currency,
          results: data.jobs.map((job: any) => ({
            title: job.title,
            company: job.company,
            location: job.location,
            jobLink: job.job_link,
            postedDate: job.posted_date,
            salary: job.salary,
            requiredSkills: job.required_skills || [],
            remoteFlag: job.remote_flag,
            regionMatch: job.region_match,
            marketAlignment: job.market_alignment,
            description: job.description,
            applicationStatus: 'none',
          })),
          totalFound: data.total_found || data.jobs.length,
          cvAnalysis: finalCvAnalysis,
          matchedSkills: finalCvAnalysis?.skills || [],
          missingSkills: [],
          searchedAt: new Date(),
        });
        await jobSearch.save();
        data.searchId = jobSearch._id;
      }

      return data;
    } catch (err: any) {
      // Log the exact upstream URL for diagnostics
      try {
        // eslint-disable-next-line no-console
        console.warn('JOB_SEARCH_UPSTREAM_FAIL', { url, params, status: err?.response?.status, data: err?.response?.data });
      } catch {}
      // Fallback retry 1: normalize and reduce params
      const retry1 = {
        keywords: String(params.keywords || '').trim(),
        location: String(params.location || '').trim(),
        max_jobs: String(params.max_jobs || '30'),
        remote_ok: String(params.remote_ok || 'false'),
      };
      try {
        const r1 = await firstValueFrom(this.http.post(url, undefined, { params: retry1 }));
        return r1.data;
      } catch (err2: any) {
        try {
          console.warn('JOB_SEARCH_UPSTREAM_RETRY1_FAIL', { url, params: retry1, status: err2?.response?.status, data: err2?.response?.data });
        } catch {}
        // Fallback retry 2: drop location, minimal query
        const retry2 = {
          keywords: retry1.keywords,
          max_jobs: '20',
          remote_ok: 'false',
        };
        try {
          const r2 = await firstValueFrom(this.http.post(url, undefined, { params: retry2 }));
          return r2.data;
        } catch (err3: any) {
          try {
            console.warn('JOB_SEARCH_UPSTREAM_RETRY2_FAIL', { url, params: retry2, status: err3?.response?.status, data: err3?.response?.data });
          } catch {}
          // Final graceful fallback: return empty results instead of 4xx to keep UI functional
          return {
            success: true,
            jobs: [],
            total_found: 0,
            keywords: params.keywords,
            location: params.location,
            region: params.region ?? '',
            remote_ok: String(params.remote_ok ?? 'false') === 'true',
            currency: params.currency ?? '',
          };
        }
      }
    }
  }

  async getHistory(userId: string, limit: number = 10): Promise<JobSearchDocument[]> {
    return this.jobSearchModel
      .find({ userId })
      .sort({ searchedAt: -1 })
      .limit(limit)
      .exec();
  }

  async getSearchById(id: string, userId: string): Promise<JobSearchDocument> {
    const search = await this.jobSearchModel.findOne({ _id: id, userId }).exec();
    if (!search) {
      throw new HttpException('Job search not found', HttpStatus.NOT_FOUND);
    }
    return search;
  }

  async updateApplicationStatus(
    userId: string,
    searchId: string,
    jobIndex: number,
    status: string
  ): Promise<JobSearchDocument> {
    const search = await this.jobSearchModel.findOne({ _id: searchId, userId }).exec();
    if (!search) {
      throw new HttpException('Job search not found', HttpStatus.NOT_FOUND);
    }
    
    if (search.results[jobIndex]) {
      search.results[jobIndex].applicationStatus = status as any;
      await search.save();
    }
    
    return search;
  }
}

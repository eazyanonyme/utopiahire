import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { firstValueFrom } from 'rxjs';
import { CareerReport, CareerReportDocument } from '../schema/career-report.schema';
import { ResumeAnalysisDocument } from '../schema/resume-analysis.schema';
import { InterviewSessionDocument } from '../schema/interview-session.schema';
import { JobSearchDocument } from '../schema/job-search.schema';
import { FootprintAnalysisDocument } from '../schema/footprint-analysis.schema';
const FormData = require('form-data');

const PY_BASE = process.env.PY_BACKEND_BASE_URL || 'http://127.0.0.1:8000';

@Injectable()
export class ReportService {
  constructor(
    private readonly http: HttpService,
    @InjectModel(CareerReport.name) private reportModel: Model<CareerReportDocument>,
    @InjectModel('ResumeAnalysis') private resumeModel: Model<ResumeAnalysisDocument>,
    @InjectModel('InterviewSession') private interviewModel: Model<InterviewSessionDocument>,
    @InjectModel('JobSearch') private jobSearchModel: Model<JobSearchDocument>,
    @InjectModel('FootprintAnalysis') private footprintModel: Model<FootprintAnalysisDocument>,
  ) {}

  async proxyCreateReport(file: Express.Multer.File) {
    try {
      const form = new FormData();
      form.append('file', file.buffer, { filename: file.originalname, contentType: file.mimetype });
      const headers = (form as any).getHeaders ? (form as any).getHeaders() : {};
      const resp = await firstValueFrom(this.http.post(`${PY_BASE}/create_report`, form as any, { headers }));
      const data = resp.data;
      
      // New create_report returns { report: { report_text, extracted, meta } }
      // Transform to match expected structure
      if (data.report) {
        return {
          success: true,
          report: data.report.report_text || data.report,
          extracted: data.report.extracted || {},
          meta: data.report.meta || {},
        };
      }
      
      return data;
    } catch (err: any) {
      const status = err?.response?.status ?? 502;
      const data = err?.response?.data ?? { message: err?.message || 'Upstream error' };
      throw new HttpException(data, status);
    }
  }

  async proxyAggregate(payload: any, userId?: string) {
    try {
      // If userId is provided, fetch latest data from MongoDB instead of using payload
      let enrichedPayload = payload;
      
      if (userId) {
        enrichedPayload = await this.buildAggregatePayload(userId);
      }
      
      const resp = await firstValueFrom(this.http.post(`${PY_BASE}/create_report/aggregate`, enrichedPayload));
      const data = resp.data;
      
      // Save report to MongoDB - focusing on the strategic summary text
      if (userId && data.success && data.report) {
        const reportData = data.report;
        
        // Ensure we have the report text (the strategic summary)
        if (!reportData.report_text) {
          throw new HttpException('Report generation failed: No report text generated', HttpStatus.INTERNAL_SERVER_ERROR);
        }
        
        const report = new this.reportModel({
          userId,
          reportText: reportData.report_text,
          metadata: {
            // Store metadata for reference but don't use in UI
            totalSkills: reportData.aggregated_data?.total_skills || 0,
            keySkills: reportData.aggregated_data?.key_skills || [],
            experienceYears: reportData.aggregated_data?.experience_years || 0,
            interviewScore: reportData.aggregated_data?.interview_score || 0,
            totalJobsFound: reportData.aggregated_data?.total_jobs_found || 0,
            overallCareerScore: reportData.aggregated_data?.overall_career_score || 0,
            careerReadinessLevel: reportData.aggregated_data?.career_readiness_level || 'beginner',
          },
          generatedAt: new Date(),
        });
        await report.save();
        
        // Return simplified response focused on the report text
        return {
          success: true,
          reportId: report._id,
          report: {
            _id: report._id,
            reportText: report.reportText,
            generatedAt: report.generatedAt,
          },
        };
      }
      
      return data;
    } catch (err: any) {
      const status = err?.response?.status ?? 502;
      const data = err?.response?.data ?? { message: err?.message || 'Upstream error' };
      throw new HttpException(data, status);
    }
  }

  private async buildAggregatePayload(userId: string): Promise<any> {
    // Fetch latest data from each collection
    const [latestResume, latestInterview, latestJobSearch, githubFootprint, stackoverflowFootprint] = await Promise.all([
      this.resumeModel.findOne({ userId }).sort({ analyzedAt: -1 }).lean(),
      this.interviewModel.findOne({ userId, status: 'completed' }).sort({ completedAt: -1 }).lean(),
      this.jobSearchModel.findOne({ userId }).sort({ searchedAt: -1 }).lean(),
      this.footprintModel.findOne({ userId, platform: 'github' }).sort({ analyzedAt: -1 }).lean(),
      this.footprintModel.findOne({ userId, platform: 'stackoverflow' }).sort({ analyzedAt: -1 }).lean(),
    ]);

    // Build resume_summary matching Python's expected structure
    const resumeSummary = latestResume ? {
      keySkills: latestResume.keySkills || [],
      skills: latestResume.keySkills || [],
      experienceYears: latestResume.extractedExperience?.length || 0,
      experience: latestResume.extractedExperience || [],
      summary: latestResume.rewrittenText?.substring(0, 500) || latestResume.originalText?.substring(0, 500) || '',
      originalText: latestResume.originalText,
      rewrittenText: latestResume.rewrittenText,
    } : null;

    // Build interview_profile matching Python's expected structure
    const interviewProfile = latestInterview?.profile ? {
      profile_score: latestInterview.profile.profile_score || 0,
      top_strengths: latestInterview.profile.top_strengths || [],
      areas_for_improvement: latestInterview.profile.areas_for_improvement || [],
      overall_performance: latestInterview.profile.overall_performance || 'Intermediate',
      technical_skills: latestInterview.profile.technical_skills || [],
      soft_skills: latestInterview.profile.soft_skills || [],
      recommendations: latestInterview.profile.recommendations || [],
    } : null;

    // Build footprints matching Python's expected structure
    const footprints: any = {};
    if (githubFootprint?.githubProfile) {
      const gh = githubFootprint.githubProfile;
      footprints.github = {
        username: gh.username,
        name: gh.name,
        bio: gh.bio,
        company: gh.company,
        location: gh.location,
        public_repos: gh.publicRepos || 0,
        total_stars: gh.totalStars || 0,
        total_forks: gh.totalForks || 0,
        followers: gh.followers || 0,
        following: gh.following || 0,
        languages: gh.languages || {},
        top_repos: gh.topRepos?.slice(0, 5) || [],
        recent_activity: gh.recentActivity?.slice(0, 10) || [],
      };
    }
    if (stackoverflowFootprint?.stackoverflowProfile) {
      const so = stackoverflowFootprint.stackoverflowProfile;
      footprints.stackoverflow = {
        user_id: so.userId,
        display_name: so.displayName,
        reputation: so.reputation || 0,
        badge_counts: so.badgeCounts || { gold: 0, silver: 0, bronze: 0 },
        top_tags: so.topTags?.slice(0, 5).map((t: any) => (typeof t === 'string' ? t : t.name)) || [],
        accepted_answer_rate: so.acceptedAnswerRate,
        recent_questions: so.recentQuestions?.slice(0, 5) || [],
        recent_answers: so.recentAnswers?.slice(0, 5) || [],
      };
    }

    // Build job_market matching Python's expected structure
    const jobMarket = latestJobSearch ? {
      region: latestJobSearch.region || latestJobSearch.location || 'Unknown',
      jobs: latestJobSearch.results?.slice(0, 10).map((j: any) => ({
        title: j.title,
        company: j.company,
        location: j.location,
        remote_flag: j.remoteFlag,
        market_alignment: j.marketAlignment,
        salary_range: j.salaryRange,
        description: j.description,
      })) || [],
      total_found: latestJobSearch.totalFound || latestJobSearch.results?.length || 0,
      matched_skills: latestJobSearch.matchedSkills || [],
      cv_analysis: latestJobSearch.cvAnalysis,
    } : null;

    return {
      resume_summary: resumeSummary,
      interview_profile: interviewProfile,
      footprints: footprints,
      job_market: jobMarket,
    };
  }

  async getHistory(userId: string, limit: number = 10): Promise<CareerReportDocument[]> {
    return this.reportModel
      .find({ userId })
      .select('reportText generatedAt userId')
      .sort({ generatedAt: -1 })
      .limit(limit)
      .exec();
  }

  async getById(id: string, userId: string): Promise<CareerReportDocument> {
    const report = await this.reportModel
      .findOne({ _id: id, userId })
      .select('reportText generatedAt userId')
      .exec();
    if (!report) {
      throw new HttpException('Career report not found', HttpStatus.NOT_FOUND);
    }
    return report;
  }

  async getLatest(userId: string): Promise<CareerReportDocument | null> {
    // Only select the fields needed for the strategic summary display
    return this.reportModel
      .findOne({ userId })
      .select('reportText generatedAt userId')
      .sort({ generatedAt: -1 })
      .exec();
  }
}



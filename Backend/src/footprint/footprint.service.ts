import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { FootprintLog, FootprintLogDocument } from './schemas/footprint-log.schema';
import { FootprintAnalysis, FootprintAnalysisDocument } from '../schema/footprint-analysis.schema';

const PY_BASE = process.env.PY_BACKEND_BASE_URL || 'http://127.0.0.1:8000';

// Simple in-memory cache
const cache = new Map<string, { data: any; expiresAt: number }>();
const ttlMs = 5 * 60 * 1000;

function cacheKey(service: string, params: Record<string, any>): string {
  return `${service}:${Object.entries(params).sort((a,b) => a[0].localeCompare(b[0])).map(([k,v]) => `${k}=${v ?? ''}`).join('&')}`;
}

@Injectable()
export class FootprintService {
  constructor(
    private readonly http: HttpService,
    @InjectModel(FootprintLog.name) private logModel: Model<FootprintLogDocument>,
    @InjectModel(FootprintAnalysis.name) private analysisModel: Model<FootprintAnalysisDocument>,
  ) {}

  private async proxyGet(path: string, params: any): Promise<any> {
    const key = cacheKey(path, params);
    const now = Date.now();
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now) {
      console.log(`💾 Cache hit for ${path}`);
      return hit.data;
    }
    
    const url = `${PY_BASE}${path}`;
    console.log(`🌐 Making request to Python backend: ${url}`, params);
    
    try {
      const resp = await firstValueFrom(this.http.post(url, null, { params }));
      const data = resp.data;
      
      // Only cache successful responses
      if (data?.success !== false) {
        cache.set(key, { data, expiresAt: now + ttlMs });
        console.log(`✅ Response cached for ${path}`);
      } else {
        console.log(`⚠️ Not caching failed response for ${path}`);
      }
      
      return data;
    } catch (error) {
      console.error(`❌ Error calling Python backend ${url}:`, error.message);
      // Return error response format instead of throwing
      return {
        success: false,
        error: error.response?.data?.error || error.message,
        message: error.response?.data?.message || 'Failed to connect to analysis service'
      };
    }
  }

  async proxyAnalyzeGithub(params: { username: string; target_role: string; region: string }, userId?: string): Promise<any> {
    try {
      console.log(`📡 Proxying GitHub analysis for: ${params.username}`);
      const data = await this.proxyGet('/footprint_scanner/analyze_github', params);
      
      console.log(`📊 GitHub response success: ${data?.success}, has profile: ${!!data?.github_profile}`);
      
      await this.logModel.create({ 
        provider: 'github', 
        identifier: params.username, 
        responseSize: JSON.stringify(data).length 
      });
      
      // Save to MongoDB only if successful
      if (userId && data.success && data.github_profile) {
        const profile = data.github_profile;
        const analysis = new this.analysisModel({
          userId,
          platform: 'github',
          githubProfile: {
            username: profile.username,
            name: profile.name,
            avatarUrl: profile.avatar_url,
            bio: profile.bio,
            company: profile.company,
            location: profile.location,
            blog: profile.blog,
            publicRepos: profile.public_repos,
            followers: profile.followers,
            following: profile.following,
            totalStars: profile.total_stars,
            totalForks: profile.total_forks,
            languages: profile.languages,
            topRepos: profile.top_repos,
            recentActivity: profile.recent_activity,
            orgs: profile.orgs,
          },
          targetRole: params.target_role,
          region: params.region,
          analyzedAt: new Date(),
        });
        await analysis.save();
        data.analysisId = analysis._id;
        console.log(`✅ Saved GitHub analysis to MongoDB with ID: ${analysis._id}`);
      } else if (!data.success) {
        console.error(`❌ GitHub analysis failed: ${data.error || data.message}`);
      }
      
      return data;
    } catch (error) {
      console.error(`❌ Error in proxyAnalyzeGithub:`, error);
      // Return error response instead of throwing
      return {
        success: false,
        error: error.message || 'Failed to analyze GitHub profile',
        message: 'An error occurred while analyzing the GitHub profile'
      };
    }
  }

  async proxyAnalyzeStackOverflow(params: { user_id: string }, userId?: string): Promise<any> {
    const data = await this.proxyGet('/footprint_scanner/analyze_stackoverflow', params);
    await this.logModel.create({ provider: 'stackoverflow', identifier: params.user_id, responseSize: JSON.stringify(data).length });
    
    // Save to MongoDB
    if (userId && data.success && data.stackoverflow_profile) {
      const profile = data.stackoverflow_profile;
      const analysis = new this.analysisModel({
        userId,
        platform: 'stackoverflow',
        stackoverflowProfile: {
          userId: profile.user_id,
          displayName: profile.display_name,
          reputation: profile.reputation,
          badgeCounts: profile.badge_counts,
          profileImage: profile.profile_image,
          location: profile.location,
          websiteUrl: profile.website_url,
          aboutMe: profile.about_me,
          viewCount: profile.view_count,
          creationDate: profile.creation_date,
          lastAccessDate: profile.last_access_date,
          topTags: profile.top_tags,
          recentQuestions: profile.recent_questions,
          recentAnswers: profile.recent_answers,
          acceptedAnswerRate: profile.accepted_answer_rate,
        },
        analyzedAt: new Date(),
      });
      await analysis.save();
      data.analysisId = analysis._id;
    }
    
    return data;
  }

  async getHistory(userId: string, limit: number = 10): Promise<FootprintAnalysisDocument[]> {
    return this.analysisModel
      .find({ userId })
      .sort({ analyzedAt: -1 })
      .limit(limit)
      .exec();
  }

  async getById(id: string, userId: string): Promise<FootprintAnalysisDocument> {
    const analysis = await this.analysisModel.findOne({ _id: id, userId }).exec();
    if (!analysis) {
      throw new HttpException('Footprint analysis not found', HttpStatus.NOT_FOUND);
    }
    return analysis;
  }

  async getByPlatform(userId: string, platform: string): Promise<FootprintAnalysisDocument[]> {
    return this.analysisModel
      .find({ userId, platform })
      .sort({ analyzedAt: -1 })
      .exec();
  }
}

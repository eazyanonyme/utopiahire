import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type FootprintAnalysisDocument = FootprintAnalysis & Document;

@Schema({ timestamps: true })
export class GitHubProfile {
  @Prop()
  username: string;

  @Prop()
  name?: string;

  @Prop()
  avatarUrl?: string;

  @Prop()
  bio?: string;

  @Prop()
  company?: string;

  @Prop()
  location?: string;

  @Prop()
  blog?: string;

  @Prop()
  publicRepos?: number;

  @Prop()
  followers?: number;

  @Prop()
  following?: number;

  @Prop()
  totalStars?: number;

  @Prop()
  totalForks?: number;

  @Prop({ type: Map, of: Number })
  languages?: Map<string, number>;

  @Prop({ type: [Object], default: [] })
  topRepos?: any[];

  @Prop({ type: [Object], default: [] })
  recentActivity?: any[];

  @Prop({ type: [String], default: [] })
  orgs?: string[];
}

export const GitHubProfileSchema = SchemaFactory.createForClass(GitHubProfile);

@Schema({ timestamps: true })
export class StackOverflowProfile {
  @Prop()
  userId: string;

  @Prop()
  displayName?: string;

  @Prop()
  reputation?: number;

  @Prop({ type: Object })
  badgeCounts?: {
    gold?: number;
    silver?: number;
    bronze?: number;
  };

  @Prop()
  profileImage?: string;

  @Prop()
  location?: string;

  @Prop()
  websiteUrl?: string;

  @Prop()
  aboutMe?: string;

  @Prop()
  viewCount?: number;

  @Prop()
  creationDate?: string;

  @Prop()
  lastAccessDate?: string;

  @Prop({ type: [Object], default: [] })
  topTags?: any[];

  @Prop({ type: [Object], default: [] })
  recentQuestions?: any[];

  @Prop({ type: [Object], default: [] })
  recentAnswers?: any[];

  @Prop()
  acceptedAnswerRate?: number;
}

export const StackOverflowProfileSchema = SchemaFactory.createForClass(StackOverflowProfile);

@Schema({ timestamps: true })
export class FootprintAnalysis {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ enum: ['github', 'stackoverflow', 'linkedin'], required: true })
  platform: string;

  @Prop({ type: GitHubProfileSchema })
  githubProfile?: GitHubProfile;

  @Prop({ type: StackOverflowProfileSchema })
  stackoverflowProfile?: StackOverflowProfile;

  @Prop()
  targetRole?: string;

  @Prop()
  region?: string;

  @Prop({ type: Object })
  aiInsights?: {
    skillsIdentified?: string[];
    strengthAreas?: string[];
    experienceLevel?: string;
    communityEngagement?: string;
    recommendations?: string[];
    overallScore?: number;
  };

  @Prop()
  analyzedAt: Date;
}

export const FootprintAnalysisSchema = SchemaFactory.createForClass(FootprintAnalysis);

// Indexes
FootprintAnalysisSchema.index({ userId: 1, platform: 1, analyzedAt: -1 });
FootprintAnalysisSchema.index({ userId: 1, analyzedAt: -1 });

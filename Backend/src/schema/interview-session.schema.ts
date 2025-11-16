import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type InterviewSessionDocument = InterviewSession & Document;

@Schema({ timestamps: true })
export class InterviewResponse {
  @Prop({ required: true })
  question: string;

  @Prop({ required: true })
  questionType: string;

  @Prop({ required: true })
  response: string;

  @Prop({ type: Object })
  analysis?: {
    relevance?: number;
    clarity?: number;
    depth?: number;
    overall_score?: number;
    strengths?: string[];
    weaknesses?: string[];
    feedback?: string;
  };

  @Prop()
  questionIndex?: number;

  @Prop()
  transcribedText?: string; // For voice/video interviews

  @Prop()
  audioUrl?: string; // If audio is stored

  @Prop()
  responseTime?: number; // Time taken to answer in seconds
}

export const InterviewResponseSchema = SchemaFactory.createForClass(InterviewResponse);

@Schema({ timestamps: true })
export class InterviewSession {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  sessionId: string;

  @Prop({ enum: ['text', 'voice', 'video'], default: 'text' })
  interviewType: string;

  @Prop({ required: true })
  jobDescription: string;

  @Prop({ enum: ['technical', 'behavioral', 'mixed'], default: 'mixed' })
  interviewCategory: string;

  @Prop({ type: [InterviewResponseSchema], default: [] })
  responses: InterviewResponse[];

  @Prop({ type: Object })
  profile?: {
    overall_performance?: string;
    profile_score?: number;
    top_strengths?: string[];
    areas_for_improvement?: string[];
    technical_skills?: string[];
    soft_skills?: string[];
    recommendations?: string[];
  };

  @Prop({ type: Object })
  cameraFlags?: {
    severity_score?: number;
    risk_level?: string;
    total_look_away_events?: number;
    total_look_away_duration?: number;
    multiple_faces_detected?: number;
    no_face_events?: number;
    flagged_events?: any[];
  };

  @Prop({ enum: ['in_progress', 'completed', 'abandoned'], default: 'in_progress' })
  status: string;

  @Prop()
  startedAt: Date;

  @Prop()
  completedAt?: Date;

  @Prop()
  totalDuration?: number; // in seconds
}

export const InterviewSessionSchema = SchemaFactory.createForClass(InterviewSession);

// Indexes
InterviewSessionSchema.index({ userId: 1, createdAt: -1 });
InterviewSessionSchema.index({ sessionId: 1 });
InterviewSessionSchema.index({ userId: 1, status: 1 });

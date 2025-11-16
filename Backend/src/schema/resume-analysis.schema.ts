import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type ResumeAnalysisDocument = ResumeAnalysis & Document;

@Schema({ timestamps: true })
export class ResumeAnalysis {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  originalText: string;

  @Prop({ required: true })
  rewrittenText: string;

  @Prop({ type: [String], default: [] })
  keySkills: string[];

  @Prop({ type: [String], default: [] })
  extractedExperience: string[];

  @Prop({ type: [String], default: [] })
  educationDetails: string[];

  @Prop()
  templateId?: string;

  @Prop()
  pdfUrl?: string; // If stored in cloud storage

  @Prop({ type: Object })
  metadata?: {
    wordCount?: number;
    originalLength?: number;
    improvedLength?: number;
    processingTime?: number;
  };

  @Prop({ default: Date.now })
  analyzedAt: Date;
}

export const ResumeAnalysisSchema = SchemaFactory.createForClass(ResumeAnalysis);

// Indexes for better query performance
ResumeAnalysisSchema.index({ userId: 1, analyzedAt: -1 });

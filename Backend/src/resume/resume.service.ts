import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { firstValueFrom } from 'rxjs';
import FormData from 'form-data';
import { AxiosResponse } from 'axios';
import { Readable } from 'stream';
import { ResumeAnalysis, ResumeAnalysisDocument } from '../schema/resume-analysis.schema';

const PY_BASE = process.env.PY_BACKEND_BASE_URL || 'http://127.0.0.1:8000';

type UploadedFile = { buffer: Buffer; originalname: string; mimetype: string };

@Injectable()
export class ResumeService {
  constructor(
    private readonly http: HttpService,
    @InjectModel(ResumeAnalysis.name) private resumeModel: Model<ResumeAnalysisDocument>,
  ) {}

  async proxyRewrite(file: UploadedFile, userId?: string): Promise<any> {
    const startTime = Date.now();
    
    try {
      if (!file || !file.buffer) {
        throw new HttpException('No file uploaded or empty buffer', HttpStatus.BAD_REQUEST);
      }

      const form = new FormData();
      form.append('file', file.buffer, { filename: file.originalname, contentType: file.mimetype });
      const headers = form.getHeaders();
      const url = `${PY_BASE}/resume_writer`;
      
      const resp = await firstValueFrom(
        this.http.post(url, form, { 
          headers,
          timeout: 120000,
        })
      );
      
      // Save to MongoDB if userId is provided
      if (userId && resp.data?.rewritten_resume) {
        const processingTime = Date.now() - startTime;
        const originalText = resp.data.original_text || '';
        const rewrittenText = resp.data.rewritten_resume;
        
        // Extract experience from rewritten text (simple heuristic)
        const experience = this.extractExperience(rewrittenText);
        
        const analysis = new this.resumeModel({
          userId,
          originalText,
          rewrittenText,
          keySkills: this.extractSkills(rewrittenText),
          extractedExperience: experience,
          templateId: 'default',
          metadata: {
            wordCount: rewrittenText.split(/\s+/).length,
            originalLength: originalText.length,
            improvedLength: rewrittenText.length,
            processingTime,
          },
          analyzedAt: new Date(),
        });
        
        await analysis.save();
        resp.data.analysisId = analysis._id;
      }
      
      return resp.data;
    } catch (err: any) {
      const status = err?.response?.status ?? HttpStatus.BAD_GATEWAY;
      const data = err?.response?.data ?? err?.message ?? 'Upstream error';
      throw new HttpException({ 
        message: 'Resume rewrite failed', 
        upstream: data,
        pythonBackend: PY_BASE,
      }, status);
    }
  }

  private extractSkills(text: string): string[] {
    // Enhanced skill extraction with more comprehensive keywords
    const skillKeywords = [
      // Programming Languages
      'javascript', 'typescript', 'python', 'java', 'c++', 'c#', 'ruby', 'php', 'swift', 'kotlin', 'go', 'rust', 'scala',
      // Frontend
      'react', 'angular', 'vue', 'svelte', 'nextjs', 'next.js', 'gatsby', 'html', 'css', 'sass', 'tailwind', 'bootstrap',
      // Backend
      'node', 'nodejs', 'node.js', 'express', 'nestjs', 'django', 'flask', 'spring', 'laravel', 'fastapi',
      // Databases
      'mongodb', 'sql', 'postgresql', 'mysql', 'redis', 'dynamodb', 'cassandra', 'elasticsearch', 'oracle',
      // Cloud & DevOps
      'aws', 'azure', 'gcp', 'docker', 'kubernetes', 'jenkins', 'gitlab', 'github actions', 'terraform', 'ansible',
      'ci/cd', 'devops', 'microservices',
      // APIs & Protocols
      'rest', 'restful', 'graphql', 'grpc', 'websocket', 'api',
      // Tools & Methodologies
      'git', 'agile', 'scrum', 'jira', 'confluence', 'linux', 'bash', 'testing', 'jest', 'pytest',
      // Soft Skills
      'leadership', 'communication', 'project management', 'problem solving', 'teamwork', 'collaboration',
      // Data & ML
      'machine learning', 'data analysis', 'pandas', 'numpy', 'tensorflow', 'pytorch', 'data science'
    ];
    
    const lowerText = text.toLowerCase();
    const foundSkills = new Set<string>();
    
    // Find exact matches
    skillKeywords.forEach(skill => {
      if (lowerText.includes(skill)) {
        // Capitalize first letter for display
        foundSkills.add(skill.split(' ').map(word => 
          word.charAt(0).toUpperCase() + word.slice(1)
        ).join(' '));
      }
    });
    
    // Also try to extract from "Skills:" section more intelligently
    const skillsMatch = text.match(/Skills?:?\s*\n?([^\n]+(?:\n[^\n]+)*?)(?=\n\n|\n[A-Z]|$)/i);
    if (skillsMatch) {
      const skillsSection = skillsMatch[1];
      // Split by common delimiters: comma, semicolon, bullet points, pipes
      const extracted = skillsSection.split(/[,;•|]/).map(s => s.trim()).filter(s => s.length > 2 && s.length < 50);
      extracted.forEach(skill => foundSkills.add(skill));
    }
    
    return Array.from(foundSkills).slice(0, 30); // Limit to 30 skills
  }

  private extractExperience(text: string): string[] {
    // Extract experience entries from resume text
    const experiences: string[] = [];
    const lines = text.split('\n');
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      // Look for common experience patterns: company names, job titles, dates
      if (line.match(/\d{4}\s*-\s*(\d{4}|present|current)/i)) {
        // Found a date range, capture this entry
        const entry = [line];
        // Capture previous line (likely job title/company)
        if (i > 0) entry.unshift(lines[i-1].trim());
        // Capture next 2-3 lines (likely description)
        for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
          if (lines[j].trim()) entry.push(lines[j].trim());
        }
        experiences.push(entry.join(' '));
      }
    }
    
    return experiences.length > 0 ? experiences : ['Experience details in resume'];
  }

  async getHistory(userId: string, limit: number = 10): Promise<ResumeAnalysisDocument[]> {
    return this.resumeModel
      .find({ userId })
      .sort({ analyzedAt: -1 })
      .limit(limit)
      .exec();
  }

  async getById(id: string, userId: string): Promise<ResumeAnalysisDocument> {
    const analysis = await this.resumeModel.findOne({ _id: id, userId }).exec();
    if (!analysis) {
      throw new HttpException('Resume analysis not found', HttpStatus.NOT_FOUND);
    }
    return analysis;
  }

  async generatePdf(rewrittenResume: string, templateId: string = 'ats'): Promise<Buffer> {
    try {
      const url = `${PY_BASE}/resume_writer/pdf-from-text`;
      const response: AxiosResponse<Buffer> = await firstValueFrom(
        this.http.post(url, 
          { rewritten_resume: rewrittenResume, templateId },
          { 
            responseType: 'arraybuffer',
            timeout: 60000,
          }
        )
      );
      
      return Buffer.from(response.data);
    } catch (err: any) {
      const status = err?.response?.status ?? HttpStatus.BAD_GATEWAY;
      const data = err?.response?.data ?? err?.message ?? 'PDF generation failed';
      throw new HttpException({ 
        message: 'PDF generation failed', 
        upstream: data,
        pythonBackend: PY_BASE,
      }, status);
    }
  }

}

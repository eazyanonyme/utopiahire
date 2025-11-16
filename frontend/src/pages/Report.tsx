import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LoadingCard } from '@/components/LoadingSpinner';
import { useAggregateReport } from '@/hooks/useApiHooks';
import { useCareerInsights } from '@/hooks/useCareerInsights';
import { Lightbulb, CheckCircle, ArrowRight } from 'lucide-react';
import { toast } from '@/hooks/use-toast';

const Report: React.FC = () => {
  const navigate = useNavigate();
  const [reportGenerated, setReportGenerated] = useState(false);
  const [reportId, setReportId] = useState<string | null>(null);

  const { insights } = useCareerInsights();
  const { mutate: aggregate, isPending: isAggregating } = useAggregateReport();

  const buildAggregatePayload = () => {
    // Build payload matching Python's expected structure
    return {
      resume_summary: insights.resumeSummary ? {
        keySkills: insights.resumeSummary.keySkills || [],
        skills: insights.resumeSummary.keySkills || [],
        experience: insights.resumeSummary.experience || '',
        summary: insights.resumeSummary.summary || '',
      } : null,
      interview_profile: insights.interviewProfile ? {
        profile_score: insights.interviewProfile.profileScore || 0,
        top_strengths: insights.interviewProfile.strengths || [],
        areas_for_improvement: insights.interviewProfile.improvementAreas || [],
        overall_performance: insights.interviewProfile.readinessLevel || 'Intermediate',
      } : null,
      footprints: {
        github: insights.footprints.github ? {
          public_repos: insights.footprints.github.totalRepos || 0,
          total_stars: insights.footprints.github.totalStars || 0,
        } : undefined,
        stackoverflow: insights.footprints.stackoverflow ? {
          reputation: insights.footprints.stackoverflow.reputation || 0,
          badge_counts: insights.footprints.stackoverflow.badges || { gold: 0, silver: 0, bronze: 0 },
          top_tags: insights.footprints.stackoverflow.topTags || [],
        } : undefined,
      },
      job_market: insights.jobMarketSummary ? {
        region: insights.jobMarketSummary.lastRegion || 'Unknown',
        total_found: insights.jobMarketSummary.resultsCount || 0,
        jobs: [],
      } : null,
    };
  };

  const onGenerateAggregate = () => {
    const payload = buildAggregatePayload();
    console.log('Generating aggregate report with payload:', payload);
    
    aggregate(payload, {
      onSuccess: (res: any) => {
        console.log('Aggregate report success:', res);
        // Check for reportId in the response
        const id = res?.reportId || res?.report?._id || res?.data?.reportId;
        if (id) {
          setReportId(id);
          setReportGenerated(true);
          toast({ 
            title: 'Strategic report ready', 
            description: 'Your career development report has been generated successfully!' 
          });
        } else {
          setReportGenerated(true);
          toast({ 
            title: 'Report generated', 
            description: 'Report created successfully. View it on the Career Insights page.' 
          });
        }
      },
      onError: (error: any) => {
        console.error('Aggregate report error:', error);
        const errorMsg = error?.response?.data?.message || error?.message || 'Unknown error';
        const status = error?.response?.status;
        
        if (status === 401) {
          toast({ 
            title: 'Authentication required', 
            description: 'Your session may have expired. Please log in again.', 
            variant: 'destructive' 
          });
        } else {
          toast({ 
            title: 'Failed to generate report', 
            description: `Error: ${errorMsg}. Please ensure you have completed your profile and try again.`, 
            variant: 'destructive' 
          });
        }
      },
    });
  };

  const insightBadges = (
    <div className="flex flex-wrap gap-2">
      <Badge variant={insights.resumeSummary ? 'secondary' : 'outline'}>Resume</Badge>
      <Badge variant={insights.interviewProfile ? 'secondary' : 'outline'}>Interview</Badge>
      <Badge variant={Object.keys(insights.footprints).length ? 'secondary' : 'outline'}>Footprint</Badge>
      <Badge variant={insights.jobMarketSummary ? 'secondary' : 'outline'}>Job Market</Badge>
    </div>
  );

  return (
    <div className="container mx-auto py-8 px-4 max-w-6xl space-y-8">
      {/* Header */}
      <div className="text-center">
        <div className="flex justify-center mb-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-border">
            <Lightbulb className="h-7 w-7" />
          </div>
        </div>
        <h1 className="text-3xl font-bold mb-2">Generate Your Career Development Report</h1>
        <p className="text-xl text-muted-foreground">
          Get a strategic summary for personal development and career planning
        </p>
      </div>

      {/* Generate Strategic Report */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lightbulb className="h-5 w-5" /> 
            Generate Your Career Development Report
          </CardTitle>
          <CardDescription>
            Receive a comprehensive strategic summary combining your resume, interview performance, 
            professional footprint, and job market insights—designed to guide your personal development and career planning.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div>
              <p className="text-sm text-muted-foreground mb-3">
                Your profile data ready for analysis:
              </p>
              {insightBadges}
            </div>
            
            {isAggregating ? (
              <LoadingCard message="Generating your strategic career development report..." />
            ) : reportGenerated && reportId ? (
              <div className="space-y-4">
                <div className="p-6 rounded-lg border bg-green-50 dark:bg-green-950 text-center space-y-3">
                  <CheckCircle className="h-12 w-12 text-green-600 mx-auto" />
                  <h3 className="text-lg font-semibold text-green-900 dark:text-green-100">
                    Your Career Report is Ready!
                  </h3>
                  <p className="text-sm text-green-700 dark:text-green-300">
                    Your personalized strategic summary has been generated with AI-powered insights 
                    to help guide your career development journey.
                  </p>
                </div>
                <div className="flex gap-3 justify-center">
                  <Button onClick={() => navigate('/career-insights')} variant="default" size="lg">
                    <ArrowRight className="mr-2 h-4 w-4" />
                    View Your Report
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  This AI-powered report synthesizes all your profile data into a clear, actionable strategic summary 
                  focused on your personal development and career planning goals.
                </p>
                <Button 
                  onClick={onGenerateAggregate} 
                  disabled={isAggregating}
                  className="w-full"
                  size="lg"
                >
                  {isAggregating ? 'Generating Your Report...' : 'Generate My Career Development Report'}
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
      
    </div>
  );
};

export default Report;
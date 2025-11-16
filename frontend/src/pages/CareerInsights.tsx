import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { FileText, AlertCircle, RefreshCw, Download } from 'lucide-react';
import { LoadingCard } from '@/components/LoadingSpinner';
import { api } from '@/lib/api';
import { markdownToHtml } from '@/lib/markdownToHtml';

interface CareerReport {
  _id: string;
  reportText?: string;
  generatedAt: string;
}

export default function CareerInsights() {
  const navigate = useNavigate();
  const [report, setReport] = useState<CareerReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchLatestReport();
  }, []);

  const fetchLatestReport = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.get('/report/latest');
      if (response.data.success && response.data.report) {
        setReport(response.data.report);
      } else if (response.data.success && !response.data.report) {
        // Report doesn't exist yet, not an error
        setError('No report found. Please generate a report from the Report page first.');
      } else {
        setError('Failed to load report');
      }
    } catch (err: any) {
      console.error('Error fetching report:', err);
      // Don't show error for 401 since it will redirect
      if (err.response?.status !== 401) {
        setError(err.response?.data?.message || 'Failed to load report');
      }
    } finally {
      setLoading(false);
    }
  };

  const downloadReport = () => {
    if (!report || !report.reportText) return;
    
    const blob = new Blob([report.reportText], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `career-report-${new Date(report.generatedAt).toISOString().split('T')[0]}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="container mx-auto p-6">
        <LoadingCard message="Loading your career insights..." />
      </div>
    );
  }

  if (error || !report) {
    const isNoReport = error && error.includes('No report found');
    return (
      <div className="container mx-auto p-6 space-y-4">
        <Alert variant={isNoReport ? "default" : "destructive"}>
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{isNoReport ? 'No Career Report Available' : 'Error Loading Report'}</AlertTitle>
          <AlertDescription>
            {error || 'No report found'}
            {isNoReport && (
              <div className="mt-3 text-sm">
                <p className="font-semibold mb-2">To generate your career insights report:</p>
                <ol className="list-decimal list-inside space-y-1 ml-2">
                  <li>Complete Resume analysis</li>
                  <li>Finish an Interview session</li>
                  <li>Search for Jobs</li>
                  <li>Go to Report page and click "Generate Comprehensive Career Report"</li>
                </ol>
              </div>
            )}
          </AlertDescription>
        </Alert>
        <div className="flex gap-2">
          {isNoReport ? (
            <>
              <Button onClick={() => navigate('/report')}>
                Go to Report Page
              </Button>
              <Button variant="outline" onClick={() => navigate('/')}>
                Back to Home
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => navigate('/')}>
                Back to Home
              </Button>
              <Button variant="outline" onClick={fetchLatestReport}>
                <RefreshCw className="mr-2 h-4 w-4" />
                Retry
              </Button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-6 max-w-5xl space-y-6">
      {/* Header */}
      <div className="text-center space-y-2">
        <div className="flex justify-center mb-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary ring-2 ring-primary/20">
            <FileText className="h-8 w-8" />
          </div>
        </div>
        <h1 className="text-4xl font-bold">Strategic Career Development Report</h1>
        <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
          A comprehensive summary for personal development and career planning
        </p>
        <p className="text-sm text-muted-foreground">
          Generated on {new Date(report.generatedAt).toLocaleDateString('en-US', { 
            weekday: 'long', 
            year: 'numeric', 
            month: 'long', 
            day: 'numeric' 
          })}
        </p>
      </div>

      {/* Main Strategic Report */}
      {report.reportText ? (
        <Card className="border-2 shadow-lg">
          <CardHeader className="space-y-3 pb-6">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-2xl">Your Career Strategy</CardTitle>
                <CardDescription className="text-base mt-2">
                  AI-powered insights combining your resume, interview performance, professional footprint, and job market analysis
                </CardDescription>
              </div>
              <Button 
                variant="outline" 
                size="sm"
                onClick={downloadReport}
                className="flex items-center gap-2"
              >
                <Download className="h-4 w-4" />
                Download
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <div 
              className="prose prose-slate dark:prose-invert max-w-none
                prose-headings:font-bold prose-headings:text-foreground
                prose-h3:text-xl prose-h3:mt-8 prose-h3:mb-4
                prose-h4:text-lg prose-h4:mt-6 prose-h4:mb-3
                prose-p:text-base prose-p:leading-relaxed prose-p:mb-4
                prose-ul:my-4 prose-li:my-2
                prose-strong:text-foreground prose-strong:font-semibold"
              dangerouslySetInnerHTML={{ 
                __html: markdownToHtml(report.reportText)
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-12 text-center">
            <AlertCircle className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-lg text-muted-foreground">
              Report content is not available. Please regenerate your report.
            </p>
            <Button 
              variant="default" 
              className="mt-4"
              onClick={() => navigate('/report')}
            >
              Go to Report Page
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Action Buttons */}
      <div className="flex justify-center gap-3 pt-4">
        <Button 
          variant="outline" 
          onClick={() => navigate('/')}
        >
          Back to Home
        </Button>
        <Button 
          variant="outline"
          onClick={fetchLatestReport}
        >
          <RefreshCw className="mr-2 h-4 w-4" />
          Refresh Report
        </Button>
        <Button 
          variant="default"
          onClick={() => navigate('/report')}
        >
          Generate New Report
        </Button>
      </div>
    </div>
  );
}

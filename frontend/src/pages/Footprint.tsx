import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Progress } from '@/components/ui/progress';
import { LoadingCard } from '@/components/LoadingSpinner';
import { useAnalyzeGithub, useAnalyzeStackOverflow } from '@/hooks/useApiHooks';
import { useCareerInsights } from '@/hooks/useCareerInsights';
import { Activity, Github, Layers } from 'lucide-react';

const Footprint: React.FC = () => {
  const [ghUser, setGhUser] = useState('');
  const [soUserId, setSoUserId] = useState('');

  const { stashFootprintInsight } = useCareerInsights();

  const { mutate: analyzeGithub, data: ghData, isPending: ghLoading } = useAnalyzeGithub();
  const { mutate: analyzeStackOverflow, data: soData, isPending: soLoading } = useAnalyzeStackOverflow();

  const onAnalyzeGithub = () => {
    if (!ghUser.trim()) return;
    analyzeGithub({ username: ghUser });
  };

  const onAnalyzeStackOverflow = () => {
    if (!soUserId.trim()) return;
    analyzeStackOverflow({ user_id: soUserId });
  };

  const gh = ghData?.github_profile;
  const so = soData?.stackoverflow_profile;

  return (
    <div className="container mx-auto py-8 px-4 max-w-6xl space-y-8">
      {/* Header */}
      <div className="text-center">
        <div className="flex justify-center mb-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-warning-light text-warning ring-1 ring-border">
            <Activity className="h-7 w-7" />
          </div>
        </div>
        <h1 className="text-3xl font-bold mb-2">Digital Footprint</h1>
        <p className="text-xl text-muted-foreground">Analyze your presence on GitHub and StackOverflow</p>
      </div>

      {/* GitHub */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Github className="h-5 w-5" /> GitHub</CardTitle>
          <CardDescription>Enter a username to retrieve public profile and contributions</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid md:grid-cols-3 gap-4">
            <div className="space-y-2 md:col-span-1">
              <Label htmlFor="gh">Username</Label>
              <Input id="gh" placeholder="e.g., octocat" value={ghUser} onChange={(e) => setGhUser(e.target.value)} />
              <Button className="w-full" onClick={onAnalyzeGithub} disabled={ghLoading} variant="accent">{ghLoading ? 'Analyzing…' : 'Analyze GitHub'}</Button>
            </div>
            <div className="md:col-span-2">
              {ghLoading ? (
                <LoadingCard message="Fetching GitHub profile..." />
              ) : gh ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    {gh.avatar_url && (<img src={gh.avatar_url} alt={gh.username} className="h-16 w-16 rounded-full border" />)}
                    <div>
                      <div className="text-xl font-semibold">{gh.name || gh.username}</div>
                      <div className="text-sm text-muted-foreground">{gh.bio || '—'}</div>
                      <div className="mt-2 flex flex-wrap gap-2 text-sm text-muted-foreground">
                        <Badge variant="secondary">Repos {gh.public_repos}</Badge>
                        <Badge variant="secondary">Stars {gh.total_stars}</Badge>
                        <Badge variant="secondary">Followers {gh.followers}</Badge>
                      </div>
                    </div>
                  </div>
                  <Separator />
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <div className="text-sm font-semibold mb-2">Top Repositories</div>
                      <div className="space-y-2">
                        {gh.top_repos?.slice(0, 5).map((r: any, i: number) => (
                          <a key={i} href={r.html_url} target="_blank" rel="noreferrer" className="block p-3 border rounded-lg hover:shadow-sm">
                            <div className="flex items-center justify-between">
                              <div className="font-medium">{r.name}</div>
                              <div className="text-sm text-muted-foreground">⭐ {r.stars}</div>
                            </div>
                            {r.language && <div className="text-xs text-muted-foreground mt-1">{r.language}</div>}
                            {r.description && <div className="text-sm text-muted-foreground mt-1 line-clamp-2">{r.description}</div>}
                          </a>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-sm font-semibold mb-2">Languages</div>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(gh.languages || {}).sort((a:any,b:any)=> (b[1] as number) - (a[1] as number)).slice(0,8).map(([lang]) => (
                          <Badge key={lang} variant="outline">{lang}</Badge>
                        ))}
                      </div>
                      <div className="text-sm font-semibold mt-4 mb-2">Recent Activity</div>
                      <ul className="text-sm text-muted-foreground space-y-1">
                        {(gh.recent_activity || []).slice(0,5).map((ev: any, i: number) => (
                          <li key={i}>{ev.type} • {ev.repo} • {new Date(ev.created_at).toLocaleDateString()}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-sm text-muted-foreground">Enter a username and click Analyze.</div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* StackOverflow */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Layers className="h-5 w-5" /> StackOverflow</CardTitle>
          <CardDescription>Enter StackOverflow user ID</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid md:grid-cols-3 gap-4">
            <div className="space-y-2 md:col-span-1">
              <Label htmlFor="so">User ID</Label>
              <Input id="so" placeholder="e.g., 22656" value={soUserId} onChange={(e) => setSoUserId(e.target.value)} />
              <Button className="w-full" onClick={onAnalyzeStackOverflow} disabled={soLoading} variant="accent">{soLoading ? 'Analyzing…' : 'Analyze StackOverflow'}</Button>
            </div>
            <div className="md:col-span-2">
              {soLoading ? (
                <LoadingCard message="Fetching StackOverflow profile..." />
              ) : so ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    {so.profile_image && (<img src={so.profile_image} alt={so.display_name} className="h-16 w-16 rounded-full border" />)}
                    <div>
                      <div className="text-xl font-semibold">{so.display_name}</div>
                      <div className="text-sm text-muted-foreground">Reputation {so.reputation}</div>
                      <div className="mt-2 flex gap-2 text-sm text-muted-foreground flex-wrap">
                        <Badge variant="secondary">Gold {so.badge_counts?.gold || 0}</Badge>
                        <Badge variant="secondary">Silver {so.badge_counts?.silver || 0}</Badge>
                        <Badge variant="secondary">Bronze {so.badge_counts?.bronze || 0}</Badge>
                      </div>
                    </div>
                  </div>
                  <Separator />
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <div className="text-sm font-semibold mb-2">Top Tags</div>
                      <div className="flex flex-wrap gap-2">
                        {(so.top_tags || []).slice(0,8).map((t:any,i:number)=>(<Badge key={i} variant="outline">{t.tag_name} • {t.answer_score}</Badge>))}
                      </div>
                      <div className="text-sm font-semibold mt-4 mb-2">Recent Questions</div>
                      <ul className="text-sm text-muted-foreground space-y-1">
                        {(so.recent_questions || []).map((q:any,i:number)=>(<li key={i}>• {q.title}</li>))}
                      </ul>
                    </div>
                    <div>
                      <div className="text-sm font-semibold mb-2">Activity</div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-sm"><span>Answers</span><span>{so.answers}</span></div>
                        <div className="flex items-center justify-between text-sm"><span>Questions</span><span>{so.questions}</span></div>
                        <div className="flex items-center justify-between text-sm"><span>Accepted Rate</span><span>{so.accepted_answer_rate ?? '—'}{typeof so.accepted_answer_rate === 'number' ? '%' : ''}</span></div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-sm text-muted-foreground">Enter a user ID and click Analyze.</div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default Footprint;
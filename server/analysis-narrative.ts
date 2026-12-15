import { forecastClaimIssues } from '../shared/forecast-claims.ts';
import { certaintyClaimIssues } from '../shared/certainty-claims.ts';
export const analysisNarrativeIssues = (content:string):string[] => [...forecastClaimIssues(content), ...certaintyClaimIssues(content)];

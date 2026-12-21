export type OriginalPayload = { format: 'json' | 'text' | 'csv' | 'markdown'; text: string };
export type FieldDefinition = {
  type: string; definition?: string; unit?: string; enum?: (number|string)[];
  example?: boolean; required?: boolean;
};
export type RuleEvidence = { name: string; version: string; url: string; exampleCount: number; demo?: boolean };
export type ProviderResponseSchema = RuleEvidence & {
  evidence?: {origin:'observed'|'mapped'|'cli'|'example'|'gap';checked:string;refs:string[]};
  fields: Record<string,FieldDefinition>;
  params: Record<string,FieldDefinition & {min?:number;max?:number}>;
  definition: string; zh?: string;
};
export type EndpointInterpretationRule = ProviderResponseSchema & {
  title:string; description:string; status:string; id:string; provider:string; path:string;
};
export type InterpretationCoverage = {defined:number; unknown:string[]; absent:string[]; changed:string[]};
export type DataCompleteness = { fields:number; elements:number; leaves:number; accessible:boolean };
export type MarketReport = {data:unknown; coverage:InterpretationCoverage; completeness:DataCompleteness};

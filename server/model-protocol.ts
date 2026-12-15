import { z } from 'zod';
import {studyTextLimit,type StudyEffort} from '../shared/market-study.ts';

export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type ModelMessage = {
  role: string;
  content: string | null | { type: string; text?: string; image_url?: { url: string } }[];
  tool_call_id?: string;
  tool_calls?: ToolCall[];
  responseItems?: Record<string, unknown>[];
};
export type ModelReply = { content?: string | null; tool_calls?: ToolCall[]; responseItems?: Record<string, unknown>[] };
type FunctionTool = { type: string; function: { name: string; description: string; parameters: unknown } };
export type ModelProtocol = 'chat-completions' | 'responses';

export class ModelResponseError extends Error {
  constructor(message: string, readonly capabilityIssue?: 'protocol') { super(message); this.name = 'ModelResponseError'; }
}

export function modelProtocol(baseUrl: string, model: string): ModelProtocol {
  if (/\/chat\/completions\/?$/.test(baseUrl)) return 'chat-completions';
  if (/\/responses\/?$/.test(baseUrl)) return 'responses';
  // These models require Responses for tools. Explicit endpoints retain gateway compatibility.
  return /^gpt-6(?:\.1-sol|-astra)(?:-|$)/i.test(model) ? 'responses' : 'chat-completions';
}

export function modelRequestUrl(baseUrl: string, protocol: ModelProtocol): string {
  const root = baseUrl.replace(/\/+$/, '');
  const suffix = protocol === 'responses' ? '/responses' : '/chat/completions';
  return root.endsWith(suffix) ? root : root + suffix;
}

function responseInput(messages: ModelMessage[]): Record<string, unknown>[] {
  return messages.flatMap(message => {
    if (message.responseItems) return message.responseItems;
    if (message.role === 'tool') return [{ type: 'function_call_output', call_id: message.tool_call_id, output: message.content ?? '' }];
    const items: Record<string, unknown>[] = [];
    if (message.content !== null) items.push({ role: message.role, content: Array.isArray(message.content)
      ? message.content.map(part => part.type === 'image_url'
        ? { type: 'input_image', image_url: part.image_url?.url }
        : { type: message.role === 'assistant' ? 'output_text' : 'input_text', text: part.text ?? '' })
      : message.content });
    for (const call of message.tool_calls ?? []) items.push({ type: 'function_call', call_id: call.id, name: call.function.name, arguments: call.function.arguments });
    return items;
  });
}

export function modelRequestBody(protocol: ModelProtocol, model: string, messages: ModelMessage[], maxTokens: number, tools?: readonly FunctionTool[], forcedTool?: string, studyEffort?: StudyEffort) {
  if (forcedTool && !tools?.some(tool => tool.function.name === forcedTool)) throw new Error('指定的模型工具不可用');
  if (protocol === 'chat-completions') return {
    model, messages: messages.map(({ responseItems: _items, ...message }) => message),
    ...(studyEffort ? {response_format:{type:'json_object'},thinking:{type:studyEffort==='off'?'disabled':'enabled'},
      ...(studyEffort==='off'?{}:{reasoning_effort:studyEffort})} : {temperature:0.3}),
    max_tokens: maxTokens, stream: false, store: false,
    ...(tools?.length ? { tools, tool_choice: forcedTool ? { type: 'function', function: { name: forcedTool } } : 'auto', parallel_tool_calls: false } : {}),
  };
  const reasoningModel = /^gpt-6(?:\.1-sol|-astra)(?:-|$)/i.test(model);
  return {
    model, input: responseInput(messages), max_output_tokens: maxTokens + (reasoningModel ? 4096 : 0), stream: false, store: false,
    ...(studyEffort ? {reasoning:{effort:studyEffort==='off'?'none':studyEffort}} :
      reasoningModel ? { reasoning: { effort: 'low' }, include: ['reasoning.encrypted_content'] } : {}),
    ...(tools?.length ? { tools: tools.map(tool => ({ type: 'function', ...tool.function, strict: false })), tool_choice: forcedTool ? { type: 'function', name: forcedTool } : 'auto', parallel_tool_calls: false } : {}),
  };
}

const callFunction = z.object({ name: z.string().min(1).max(128), arguments: z.string().max(16000) });
const chatSchema = (limit:number) => z.object({ choices: z.array(z.object({
  finish_reason: z.string().nullish(),
  message: z.object({
    role: z.literal('assistant').optional(), content: z.string().max(limit).nullish(), refusal: z.string().nullish(),
    tool_calls: z.array(z.object({ id: z.string().min(1).max(512), type: z.literal('function'), function: callFunction })).max(4).nullish(),
    function_call: z.unknown().optional(),
  }),
})).min(1) });
const responseSchema = z.object({
  status: z.string(),
  output: z.array(z.record(z.string(), z.unknown())).max(64),
});
const responseMessage = (limit:number) => z.object({
  type: z.literal('message'), role: z.literal('assistant'), status: z.literal('completed'),
  content: z.array(z.union([
    z.object({ type: z.literal('output_text'), text: z.string().max(limit) }),
    z.object({ type: z.literal('refusal'), refusal: z.string() }),
  ])).max(32),
});
const responseFunction = callFunction.extend({ type: z.literal('function_call'), call_id: z.string().min(1).max(512), status: z.literal('completed').optional() });
const reasoningItem = z.object({
  type: z.literal('reasoning'), id: z.string().min(1).max(512),
  summary: z.array(z.object({ type: z.literal('summary_text'), text: z.string().max(40000) })).max(64),
  status: z.literal('completed').optional(), encrypted_content: z.string().max(2_000_000).nullish(),
});

function replayItem(item: Record<string, unknown>): Record<string, unknown> {
  const { created_by: _creator, parsed_arguments: _arguments, ...input } = item;
  if (input.type === 'message' && Array.isArray(input.content)) input.content = input.content.map(part => {
    const { parsed: _parsed, ...content } = part as Record<string, unknown>;
    return content;
  });
  return input;
}

const ordinaryReply={chat:chatSchema(40000),message:responseMessage(40000),limit:40000};
const studyReply={chat:chatSchema(studyTextLimit),message:responseMessage(studyTextLimit),limit:studyTextLimit};
export function readModelReply(protocol: ModelProtocol, payload: unknown, toolsAvailable: boolean, study=false): ModelReply {
  const schema=study?studyReply:ordinaryReply;
  let reply: ModelReply;
  if (protocol === 'chat-completions') {
    const parsed = schema.chat.safeParse(payload);
    if (!parsed.success) throw new ModelResponseError('模型响应格式或长度无效，未采用该回答', parsed.error.issues.some(issue => issue.code === 'too_big') ? undefined : 'protocol');
    const { finish_reason: reason, message } = parsed.data.choices[0], calls = message.tool_calls ?? undefined;
    if (reason === 'length') throw new ModelResponseError('模型回答达到长度限制，未采用不完整内容');
    if (reason === 'content_filter' || message.refusal?.trim()) throw new ModelResponseError('模型未提供可用的完整分析');
    if (reason != null && !['stop', 'tool_calls'].includes(reason) || message.function_call != null)
      throw new ModelResponseError('模型响应未正常结束，未采用该回答', 'protocol');
    if (reason === 'tool_calls' && !calls?.length || reason === 'stop' && calls?.length)
      throw new ModelResponseError('模型结束状态与工具调用不一致', 'protocol');
    reply = { content: message.content, tool_calls: calls };
  } else {
    const parsed = responseSchema.safeParse(payload);
    if (!parsed.success) throw new ModelResponseError('模型 Responses 响应格式无效，未采用该回答', parsed.error.issues.some(issue => issue.code === 'too_big') ? undefined : 'protocol');
    if (parsed.data.status !== 'completed') throw new ModelResponseError('模型 Responses 未完整结束，未采用不完整分析或图形');
    const texts: string[] = [], calls: ToolCall[] = [];
    for (const item of parsed.data.output) {
      if (item.type === 'message') {
        const message = schema.message.safeParse(item);
        if (!message.success) throw new ModelResponseError('模型 Responses 文本格式无效', message.error.issues.some(issue => issue.code === 'too_big') ? undefined : 'protocol');
        for (const part of message.data.content) {
          if (part.type === 'refusal') throw new ModelResponseError('模型未提供可用的完整分析');
          texts.push(part.text);
        }
      } else if (item.type === 'function_call') {
        const call = responseFunction.safeParse(item);
        if (!call.success) throw new ModelResponseError('模型 Responses 工具调用格式无效', 'protocol');
        calls.push({ id: call.data.call_id, type: 'function', function: { name: call.data.name, arguments: call.data.arguments } });
      } else if (item.type === 'reasoning') {
        if (!reasoningItem.safeParse(item).success) throw new ModelResponseError('模型 Responses 推理记录格式无效', 'protocol');
      } else throw new ModelResponseError('模型返回了本轮不支持的输出工具，未执行', 'protocol');
    }
    const content = texts.join('\n');
    if (content.length > schema.limit) throw new ModelResponseError('模型回答超出长度限制');
    reply = { content, tool_calls: calls.length ? calls : undefined, responseItems: parsed.data.output.map(replayItem) };
  }
  const calls = reply.tool_calls;
  if (calls?.length && (!toolsAvailable || calls.length > 4 || new Set(calls.map(call => call.id)).size !== calls.length))
    throw new ModelResponseError('模型返回不允许或重复的工具调用', 'protocol');
  return reply;
}

export type Attachment = { name: string; source: string; text: string };

export type UserMessage =
  | { role: 'user'; content: string }
  | { role: 'user'; content: string; attachment: Attachment }
  /** data: URL; images aren't kept in history */
  | { role: 'user'; content?: never; image: string };

export type AssistantMessage = {
  role: 'assistant';
  text: string;
  reasoning: string;
  /** set while streaming */
  pending?: boolean;
  error?: string;
};

export type Message = UserMessage | AssistantMessage;

export const attachmentContent = ({ name, source, text }: Attachment) =>
  `<attachment name="${name}" source="${source}">\n${text}\n</attachment>`;

import type { Attachment } from './types';

export const ODF_TYPES = new Set([
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/vnd.oasis.opendocument.graphics',
]);
export const ODF_EXTS = new Set(['odt', 'ods', 'odp', 'odg', 'fodt', 'fods', 'fodp']);
export const OFFICE_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);
export const OFFICE_EXTS = new Set(['docx', 'pptx']);
export const TEXT_EXTS = new Set(['txt', 'md', 'csv', 'json', 'xml', 'yaml', 'yml', 'log', 'ini', 'conf']);
export const THUMBNAIL_EXTS = new Set([
  'bmp', 'gif', 'jpeg', 'jpg', 'png', 'webp', 'pdf',
  'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'ods', 'odp', 'odg',
]);

export function extOf(filename: string): string {
  return filename.split('.').pop()?.toLowerCase() ?? '';
}

export interface AttachmentKind {
  ext: string;
  isImage: boolean;
  isPdf: boolean;
  isOdf: boolean;
  isOffice: boolean;
  isText: boolean;
  canPreview: boolean;
  canThumbnail: boolean;
}

// Какие вложения умеем показывать во встроенном просмотрщике / для каких есть миниатюра
export function attachmentKind(a: Attachment): AttachmentKind {
  const ext = extOf(a.filename);
  const isImage = (a.content_type?.startsWith('image/') ?? false) || new Set(['bmp', 'gif', 'jpeg', 'jpg', 'png', 'webp', 'svg']).has(ext);
  const isPdf = a.content_type === 'application/pdf' || ext === 'pdf';
  const isOdf = ODF_TYPES.has(a.content_type ?? '') || ODF_EXTS.has(ext);
  const isOffice = OFFICE_TYPES.has(a.content_type ?? '') || OFFICE_EXTS.has(ext);
  const isText = (a.content_type?.startsWith('text/') ?? false) || TEXT_EXTS.has(ext);
  return {
    ext,
    isImage,
    isPdf,
    isOdf,
    isOffice,
    isText,
    canPreview: isImage || isPdf || isOdf || isOffice || isText,
    canThumbnail: isImage || isPdf || THUMBNAIL_EXTS.has(ext),
  };
}

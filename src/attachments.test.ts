import { describe, expect, it } from 'vitest';
import { attachmentKind } from './attachments';
import type { Attachment } from './types';

function attachment(filename: string, contentType?: string): Attachment {
  return { id: 1, filename, filesize: 10, content_type: contentType, content_url: '/attachments/1' };
}

describe('attachmentKind', () => {
  it('recognizes previewable formats by extension when Redmine omits content_type', () => {
    expect(attachmentKind(attachment('spec.PDF')).isPdf).toBe(true);
    expect(attachmentKind(attachment('notes.log')).isText).toBe(true);
    expect(attachmentKind(attachment('screen.PNG')).isImage).toBe(true);
  });

  it('keeps unsupported binary files download-only', () => {
    expect(attachmentKind(attachment('archive.zip', 'application/zip')).canPreview).toBe(false);
  });
});

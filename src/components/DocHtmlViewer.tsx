import { useEffect, useState } from 'react';
import type { Attachment } from '../types';
import { docHtmlUrl, inlineAttachmentUrl, proxyUrl } from '../api';
import { attachmentKind } from '../attachments';
import { OfficeViewer } from './OfficeViewer';

type State =
  | { phase: 'loading' }
  | { phase: 'html'; html: string }
  | { phase: 'fallback' };

/**
 * Просмотр документа: сначала пробуем серверный HTML от LibreOffice (быстрый, точный,
 * кэшируется по digest файла). Если сервер ответил не 200 — например, LibreOffice не
 * установлен и вернул 501, — падаем на встроенный JS-рендер (mammoth / pptx / ViewerJS).
 */
export function DocHtmlViewer({ attachment }: { attachment: Attachment }) {
  const [state, setState] = useState<State>({ phase: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ phase: 'loading' });
    void (async () => {
      try {
        const response = await fetch(docHtmlUrl(attachment.id), { signal: controller.signal });
        if (!response.ok) {
          setState({ phase: 'fallback' }); // 501/415/502 — сервер явно сказал «не смог», не ждём
          return;
        }
        const html = await response.text();
        if (!controller.signal.aborted) setState({ phase: 'html', html });
      } catch (error) {
        if ((error as Error).name !== 'AbortError') setState({ phase: 'fallback' });
      }
    })();
    return () => controller.abort();
  }, [attachment.id]);

  if (state.phase === 'loading') {
    return <div className="dochtml-status" role="status">Готовлю документ…</div>;
  }

  if (state.phase === 'html') {
    return (
      <iframe
        className="dochtml-frame"
        title={attachment.filename}
        srcDoc={state.html}
        // Документ рендерим изолированно: без скриптов и доступа к нашему origin
        sandbox=""
      />
    );
  }

  // Фолбэк на клиентский рендер того же файла
  const { isOdf, isOffice } = attachmentKind(attachment);
  const inlineSrc = inlineAttachmentUrl(attachment.id);
  if (isOffice) return <OfficeViewer src={inlineSrc} filename={attachment.filename} />;
  if (isOdf) {
    // ViewerJS (webodf) получает URL документа через hash
    const viewerSrc = `/ViewerJS/index.html#${encodeURIComponent(inlineSrc)}`;
    return <iframe src={viewerSrc} title={attachment.filename} className="odf-frame" />;
  }
  // Для таблиц/старых форматов без JS-рендера — честно предлагаем скачать
  return (
    <div className="dochtml-status error">
      <div>
        Предпросмотр недоступен: на сервере нет LibreOffice, а встроенного просмотра для этого формата нет.
        <br />
        <a href={proxyUrl(attachment.content_url)} target="_blank" rel="noreferrer">Скачать файл</a>
      </div>
    </div>
  );
}

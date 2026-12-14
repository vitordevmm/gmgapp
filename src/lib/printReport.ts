/**
 * Imprime qualquer relatório completo em múltiplas páginas reais (A4),
 * sem nunca cortar em 1 página por causa de `h-screen` ou `overflow-hidden` do layout do dashboard.
 */
export function printFullReportElement(elementId: string, documentTitle: string): void {
  const sourceEl = document.getElementById(elementId);
  if (!sourceEl) {
    window.print();
    return;
  }

  // Coleta todas as folhas de estilo carregadas na página (Tailwind + fontes)
  const styleNodes = Array.from(
    document.querySelectorAll('style, link[rel="stylesheet"]')
  )
    .map((node) => node.outerHTML)
    .join('\n');

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  const currentPosto =
    document.documentElement.getAttribute('data-posto') || 'Tupaciguara';

  doc.open();
  doc.write(`<!doctype html>
<html lang="pt-BR" data-posto="${currentPosto}">
  <head>
    <meta charset="UTF-8" />
    <title>${documentTitle}</title>
    ${styleNodes}
    <style>
      @page {
        size: A4 portrait;
        margin: 10mm;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
        background: #ffffff !important;
        color: #0f172a !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .gmg-no-print {
        display: none !important;
      }
      .gmg-printable-report,
      .gmg-printable-scroll-body {
        max-height: none !important;
        height: auto !important;
        overflow: visible !important;
        box-shadow: none !important;
        border: none !important;
      }
      table {
        width: 100% !important;
        page-break-inside: auto;
      }
      thead {
        display: table-header-group;
      }
      tfoot {
        display: table-footer-group;
      }
      tr {
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .gmg-print-block {
        page-break-inside: avoid;
        break-inside: avoid;
        margin-bottom: 16px;
      }
    </style>
  </head>
  <body>
    <div class="gmg-printable-report">
      ${sourceEl.innerHTML}
    </div>
  </body>
</html>`);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }
  };

  // Aguarda carregamento de estilos do iframe antes de abrir o diálogo de impressão
  if (iframe.contentWindow.document.readyState === 'complete') {
    setTimeout(triggerPrint, 250);
  } else {
    iframe.onload = () => setTimeout(triggerPrint, 250);
  }
}

/**
 * Convert markdown text to HTML for report display
 * Handles headers, bold text, lists, and paragraphs
 */
export function markdownToHtml(markdown: string): string {
  if (!markdown) return '';

  let html = markdown;

  // Convert headers (must be done before other replacements)
  html = html.replace(/^### (.+)$/gm, '<h3 class="text-lg font-semibold mt-6 mb-3 text-primary">$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2 class="text-xl font-bold mt-8 mb-4">$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h1 class="text-2xl font-bold mt-8 mb-4">$1</h1>');

  // Convert bold text
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold">$1</strong>');

  // Split into lines for list processing
  const lines = html.split('\n');
  const processedLines: string[] = [];
  let inList = false;
  let listType: 'ul' | 'ol' | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Check for unordered list items
    if (/^[-•*]\s+(.+)/.test(trimmed)) {
      const content = trimmed.replace(/^[-•*]\s+/, '');
      if (!inList || listType !== 'ul') {
        if (inList && listType === 'ol') {
          processedLines.push('</ol>');
        }
        processedLines.push('<ul class="list-disc ml-6 my-2 space-y-1">');
        inList = true;
        listType = 'ul';
      }
      processedLines.push(`<li class="text-sm">${content}</li>`);
      continue;
    }

    // Check for ordered list items
    if (/^\d+\.\s+(.+)/.test(trimmed)) {
      const content = trimmed.replace(/^\d+\.\s+/, '');
      if (!inList || listType !== 'ol') {
        if (inList && listType === 'ul') {
          processedLines.push('</ul>');
        }
        processedLines.push('<ol class="list-decimal ml-6 my-2 space-y-1">');
        inList = true;
        listType = 'ol';
      }
      processedLines.push(`<li class="text-sm">${content}</li>`);
      continue;
    }

    // Close list if we're in one and this line is not a list item
    if (inList && trimmed !== '') {
      processedLines.push(listType === 'ul' ? '</ul>' : '</ol>');
      inList = false;
      listType = null;
    }

    // Handle headers (already converted)
    if (trimmed.startsWith('<h')) {
      processedLines.push(line);
      continue;
    }

    // Handle empty lines
    if (trimmed === '') {
      if (inList) {
        processedLines.push(listType === 'ul' ? '</ul>' : '</ol>');
        inList = false;
        listType = null;
      }
      processedLines.push('<div class="h-2"></div>');
      continue;
    }

    // Regular paragraph
    processedLines.push(`<p class="text-sm leading-relaxed mb-3">${line}</p>`);
  }

  // Close any open list at the end
  if (inList) {
    processedLines.push(listType === 'ul' ? '</ul>' : '</ol>');
  }

  return processedLines.join('\n');
}

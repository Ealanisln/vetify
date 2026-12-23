import { parseInlineMarkdown } from '@/lib/changelog-parser';

interface InlineMarkdownProps {
  text: string;
}

/**
 * Renders the inline markdown of a changelog item (**bold**, `code` and
 * [links](url)) as elements, so the markers are not shown as text.
 */
export function InlineMarkdown({ text }: InlineMarkdownProps) {
  return (
    <>
      {parseInlineMarkdown(text).map((segment, index) => {
        let node: React.ReactNode = segment.text;

        if (segment.code) {
          node = (
            <code className="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-[0.9em] break-words">
              {node}
            </code>
          );
        }
        if (segment.href) {
          node = (
            <a
              href={segment.href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline"
            >
              {node}
            </a>
          );
        }
        if (segment.bold) {
          node = <strong className="font-semibold text-gray-900 dark:text-gray-100">{node}</strong>;
        }

        return <span key={index}>{node}</span>;
      })}
    </>
  );
}

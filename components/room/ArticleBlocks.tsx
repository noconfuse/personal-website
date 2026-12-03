import type { ArticleBlock } from './article';

export default function ArticleBlocks({ blocks }: { blocks: ArticleBlock[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        if (block.kind === 'h') return <h3 key={index}>{block.text}</h3>;
        if (block.kind === 'quote') return <blockquote key={index}>{block.text}</blockquote>;
        if (block.kind === 'li') return <p className="room-article-item" key={index}>{block.text}</p>;
        if (block.kind === 'code') {
          return <pre className="room-article-code" key={index}><code>{block.text}</code></pre>;
        }
        if (block.kind === 'img') {
          return (
            <figure className="room-article-figure" key={index}>
              <img src={block.src} alt={block.text} loading="lazy" />
              <figcaption>{block.text}</figcaption>
            </figure>
          );
        }
        if (block.kind === 'table') {
          return (
            <div className="room-article-table-wrap" key={index}>
              <table className="room-article-table">
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => rowIndex === 0
                        ? <th key={cellIndex}>{cell}</th>
                        : <td key={cellIndex}>{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return <p key={index}>{block.text}</p>;
      })}
    </>
  );
}

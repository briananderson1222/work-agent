import { useNavigation, type WorkspaceComponentProps } from '@stallion-ai/sdk';
import './layout.css';

const documents = [
  { name: 'product-brief.md', status: 'indexed', chunks: 12 },
  { name: 'support-runbook.md', status: 'indexed', chunks: 8 },
  { name: 'api-reference.md', status: 'pending review', chunks: 18 },
];

function KnowledgeLibrary() {
  return (
    <main className="docs-shell">
      <section className="docs-panel docs-panel--wide">
        <h1>Document library</h1>
        <p>
          Start with a visible intake queue before adding automated syncing or
          enrichment providers.
        </p>
        <ul className="docs-list">
          {documents.map((document) => (
            <li key={document.name}>
              <span>{document.name}</span>
              <code>
                {document.status} / {document.chunks} chunks
              </code>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function KnowledgeAsk({ onShowChat }: WorkspaceComponentProps) {
  const { setDockState } = useNavigation();

  const askQuestion = () => {
    setDockState(true);
    onShowChat?.();
  };

  return (
    <main className="docs-shell">
      <section className="docs-panel docs-panel--wide">
        <h1>Ask the docs</h1>
        <p>
          Route source-backed questions to chat while keeping the visible
          workspace focused on document scope and citation quality.
        </p>
        <button className="docs-primary" type="button" onClick={askQuestion}>
          Ask with selected sources
        </button>
      </section>
    </main>
  );
}

function KnowledgeSources() {
  return (
    <main className="docs-shell">
      <section className="docs-panel docs-panel--wide">
        <h1>Source coverage</h1>
        <div className="docs-grid">
          <article>
            <h2>Freshness</h2>
            <p>Show when each source was indexed or synced.</p>
          </article>
          <article>
            <h2>Confidence</h2>
            <p>Separate cited answers from unsupported summaries.</p>
          </article>
          <article>
            <h2>Ownership</h2>
            <p>Keep document stewards visible during review.</p>
          </article>
        </div>
      </section>
    </main>
  );
}

export const components = {
  'knowledge-library': KnowledgeLibrary,
  'knowledge-ask': KnowledgeAsk,
  'knowledge-sources': KnowledgeSources,
};

export default KnowledgeLibrary;

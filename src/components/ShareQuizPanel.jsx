import { useState } from 'react';
import { Check, Copy, Link2, Loader2, ShieldCheck } from 'lucide-react';
import { createSharedQuiz, isSupabaseConfigured } from '../services/supabaseClient.js';

export function ShareQuizPanel({
  repoFullName,
  repoUrl,
  language,
  questions,
  user,
  onQuizShared,
}) {
  const [title, setTitle] = useState(`${repoFullName || 'Repository'} Quiz`);
  const [strictProctoring, setStrictProctoring] = useState(true);
  const [isPublishing, setIsPublishing] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const configured = isSupabaseConfigured();

  const handlePublish = async () => {
    if (!questions || questions.length === 0) return;
    setIsPublishing(true);
    setError('');
    try {
      const result = await createSharedQuiz({
        title,
        repoFullName,
        repoUrl,
        language,
        questions,
        strictProctoring,
        user,
      });
      setShareUrl(result.shareUrl);
      onQuizShared?.(result.quiz);
    } catch (err) {
      setError(err?.message || 'Failed to create shareable quiz link.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="card-subtle section-stack" style={{ gap: '12px', border: '1px solid var(--primary-200)' }}>
      <div className="row-between">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.95rem' }}>
          <Link2 size={17} style={{ color: 'var(--primary-600)' }} />
          <span>Share Quiz Link with Students (Admin)</span>
        </div>
        <span className="badge badge-blue">
          <ShieldCheck size={12} />
          <span>{strictProctoring ? 'Anti-Cheat ON' : 'Standard'}</span>
        </span>
      </div>

      {!configured ? (
        <p className="field-hint">
          Connect Supabase in Setup / Admin Settings to publish cross-device student quiz URLs.
        </p>
      ) : (
        <>
          <div className="input-row">
            <input
              type="text"
              className="text-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Quiz title for students"
              aria-label="Quiz title for students"
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={handlePublish}
              disabled={isPublishing || !questions?.length}
            >
              {isPublishing ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
              <span>{shareUrl ? 'Create New Link' : 'Create Student URL'}</span>
            </button>
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={strictProctoring}
              onChange={(e) => setStrictProctoring(e.target.checked)}
            />
            <span>
              Enable 1-strike Anti-Cheat (terminates quiz &amp; notifies Admin if student switches tab/window or copies)
            </span>
          </label>

          {error && (
            <div className="alert alert-danger" style={{ padding: '8px 12px', fontSize: '0.84rem' }}>
              <span>{error}</span>
            </div>
          )}

          {shareUrl && (
            <div className="input-row" style={{ alignItems: 'center' }}>
              <input
                type="text"
                readOnly
                className="text-input mono"
                value={shareUrl}
                aria-label="Shareable student quiz URL"
                onClick={(e) => e.currentTarget.select()}
              />
              <button type="button" className="btn btn-secondary" onClick={handleCopy}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? 'Copied!' : 'Copy URL'}</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

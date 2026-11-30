import {
  ArrowRight,
  CheckCircle2,
  FileCode2,
  FolderGit2,
  Maximize2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { t } from '../utils/i18n.js';
import { ShareQuizPanel } from './ShareQuizPanel.jsx';

const OPTION_KEYS = ['A', 'B', 'C', 'D'];

export function QuizStep({
  language,
  questions,
  currentIndex,
  selectedOption,
  submittedAnswers,
  onSelectOption,
  onSubmitAnswer,
  onNext,
  onExitQuiz,
  isProctored = false,
  proctorStarted = true,
  onStartProctoredQuiz,
  terminatedViolation = '',
  quizTitle = '',
  repoFullName = '',
  repoUrl = '',
  isAdmin = false,
  user = null,
}) {
  if (terminatedViolation) {
    return (
      <section className="card" style={{ borderColor: 'var(--danger-border)' }}>
        <div className="section-stack" style={{ textAlign: 'center', alignItems: 'center', padding: '12px 0' }}>
          <div
            style={{
              width: '58px',
              height: '58px',
              borderRadius: '16px',
              background: 'var(--danger-bg)',
              color: 'var(--danger-accent)',
              border: '1px solid var(--danger-border)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ShieldAlert size={28} />
          </div>
          <div>
            <span className="badge badge-hard" style={{ marginBottom: '8px' }}>
              Quiz Terminated — Integrity Violation
            </span>
            <h2 className="card-title">Quiz Ended Immediately</h2>
            <p className="card-subtitle">
              Our anti-cheat monitor detected suspicious activity and terminated your attempt. This incident has been logged and reported to the Instructor (Admin).
            </p>
          </div>
          <div className="alert alert-danger" role="alert" style={{ width: '100%', textAlign: 'left' }}>
            <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              <strong>Detected Violation:</strong> {terminatedViolation}
            </span>
          </div>
          {onExitQuiz && (
            <button type="button" className="btn btn-secondary" onClick={onExitQuiz}>
              Back to User Portal
            </button>
          )}
        </div>
      </section>
    );
  }

  if (isProctored && !proctorStarted) {
    return (
      <section className="card">
        <div className="section-stack">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <span className="badge badge-blue">
              <ShieldCheck size={13} />
              <span>Proctored Assessment</span>
            </span>
            <span className="badge badge-neutral">{questions.length} Questions</span>
          </div>

          <div>
            <h2 className="card-title">{quizTitle || repoFullName || 'Assigned Repository Quiz'}</h2>
            <p className="card-subtitle">
              This quiz is protected by strict 1-strike anti-cheat monitoring. Read the rules before starting:
            </p>
          </div>

          <div className="alert alert-warning">
            <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ fontSize: '0.88rem', lineHeight: 1.55 }}>
              <strong>Strict Rules (1st Violation = Immediate Termination):</strong>
              <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                <li>Do <strong>NOT</strong> switch tabs, minimize the browser, or open another app/window.</li>
                <li>Do <strong>NOT</strong> right-click, copy text, or press DevTools shortcuts (F12 / Ctrl+Shift+I).</li>
                <li>Do <strong>NOT</strong> exit fullscreen once the quiz begins.</li>
                <li>Any violation immediately ends the quiz and reports your email + reason to the Admin Portal.</li>
              </ul>
            </div>
          </div>

          <div className="actions-bar" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary" onClick={onStartProctoredQuiz}>
              <Maximize2 size={16} />
              <span>Start Proctored Quiz</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  const question = questions[currentIndex];
  if (!question) return null;

  const submittedChoice = submittedAnswers[question.id];
  const isSubmitted = Boolean(submittedChoice);
  const isCorrect = submittedChoice === question.correctAnswer;
  const isLast = currentIndex === questions.length - 1;
  const progressPct = Math.round(((currentIndex + (isSubmitted ? 1 : 0)) / questions.length) * 100);

  const difficultyClass =
    question.difficulty === 'Easy'
      ? 'badge-easy'
      : question.difficulty === 'Medium'
        ? 'badge-medium'
        : 'badge-hard';

  return (
    <section className="section-stack">
      <div className="card">
        <div className="section-stack" style={{ gap: '16px' }}>
          {isProctored && (
            <div className="alert alert-info" style={{ padding: '9px 12px', fontSize: '0.82rem' }}>
              <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
              <span>
                <strong>Proctored Mode Active:</strong> Stay on this tab/window. Switching tabs or copying immediately terminates the quiz and alerts Admin.
              </span>
            </div>
          )}

          <div className="row-between">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span className="badge badge-blue">
                {t(language, 'quiz.questionCounter', {
                  current: currentIndex + 1,
                  total: questions.length,
                })}
              </span>
              <span className={`badge ${difficultyClass}`}>
                {t(language, `quiz.difficulty.${question.difficulty}`)}
              </span>
            </div>

            {!isProctored && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onExitQuiz}>
                <FolderGit2 size={14} />
                <span>{t(language, 'quiz.exitQuiz')}</span>
              </button>
            )}
          </div>

          <div className="progress-track" aria-label="Quiz progress">
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
          </div>

          <h2 className="quiz-question-text">{question.question}</h2>

          {question.codeSnippet && (
            <pre className="code-snippet-block">
              <code>{question.codeSnippet}</code>
            </pre>
          )}

          <div className="options-list" role="radiogroup" aria-label={question.question}>
            {OPTION_KEYS.map((key) => {
              const optionText = question.options?.[key] || '';
              const isChosen = (isSubmitted ? submittedChoice : selectedOption) === key;
              const isRightOption = question.correctAnswer === key;

              let optionStateClass = '';
              if (isSubmitted) {
                if (isRightOption) optionStateClass = 'correct';
                else if (isChosen && !isRightOption) optionStateClass = 'incorrect';
              } else if (isChosen) {
                optionStateClass = 'selected';
              }

              return (
                <button
                  key={key}
                  type="button"
                  disabled={isSubmitted}
                  className={`option-btn ${optionStateClass}`}
                  onClick={() => onSelectOption(key)}
                  aria-pressed={isChosen}
                >
                  <span className="option-key">{key}</span>
                  <span style={{ flex: 1 }}>{optionText}</span>
                  {isSubmitted && isRightOption && (
                    <CheckCircle2 size={19} style={{ flexShrink: 0, marginTop: '2px' }} />
                  )}
                  {isSubmitted && isChosen && !isRightOption && (
                    <XCircle size={19} style={{ flexShrink: 0, marginTop: '2px' }} />
                  )}
                </button>
              );
            })}
          </div>

          {!isSubmitted && (
            <p className="field-hint">{t(language, 'quiz.selectPrompt')}</p>
          )}

          {isSubmitted && (
            <div
              className={`alert ${isCorrect ? 'alert-success' : 'alert-danger'}`}
              role="status"
            >
              {isCorrect ? (
                <CheckCircle2 size={20} style={{ flexShrink: 0, marginTop: '2px' }} />
              ) : (
                <XCircle size={20} style={{ flexShrink: 0, marginTop: '2px' }} />
              )}
              <div className="section-stack" style={{ gap: '8px', flex: 1 }}>
                <div style={{ fontWeight: 700 }}>
                  {isCorrect
                    ? t(language, 'quiz.correctFeedback')
                    : `${t(language, 'quiz.incorrectFeedback')} — ${t(language, 'quiz.correctAnswerWas')} ${question.correctAnswer}`}
                </div>
                <div>
                  <strong>{t(language, 'quiz.explanationLabel')}:</strong> {question.explanation}
                </div>
                <div>
                  <span className="source-pill">
                    <FileCode2 size={14} />
                    <span>
                      {t(language, 'quiz.sourceFileLabel')}: {question.sourceFile}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="actions-bar" style={{ justifyContent: 'flex-end' }}>
          {!isSubmitted ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!selectedOption}
              onClick={onSubmitAnswer}
            >
              <span>{t(language, 'quiz.submitAnswer')}</span>
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={onNext}>
              <span>
                {isLast ? t(language, 'quiz.viewResults') : t(language, 'quiz.nextQuestion')}
              </span>
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      </div>

      {isAdmin && !isProctored && (
        <ShareQuizPanel
          repoFullName={repoFullName}
          repoUrl={repoUrl}
          language={language}
          questions={questions}
          user={user}
        />
      )}
    </section>
  );
}

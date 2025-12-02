import { useMemo, useState } from 'react';
import './chat-page.css';

const API_BASE = 'http://127.0.0.1:8000/api';

const INITIAL_CONFIG = {
  topic: '',
  username: '',
  language: 'en',
};

function ChatPage() {
  const [config, setConfig] = useState(INITIAL_CONFIG);
  const [questions, setQuestions] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [mainAnswer, setMainAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [flowState, setFlowState] = useState(null);
  const [followupAnswers, setFollowupAnswers] = useState({});
  const [finalResult, setFinalResult] = useState(null);
  const [followupPairs, setFollowupPairs] = useState([]);
  const [repeatState, setRepeatState] = useState(null);

  const hasQuestions = questions.length > 0;
  const currentQuestion = hasQuestions ? questions[currentIndex] : '';
  const isLastQuestion = hasQuestions && currentIndex === questions.length - 1;
  const currentFollowupQuestion = flowState?.follow_ups?.[0] || '';
  const targetFollowups = flowState?.target_followups || flowState?.max_followups || 1;
  const followupStep = flowState?.followup_index || followupPairs.length + 1;

  const preventPlainEnter = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
    }
  };

  const followupProgressLabel = useMemo(() => {
    if (!flowState?.needs_followups) {
      return 'Consultant check-in';
    }

    const boundedStep = Math.min(followupStep, targetFollowups);
    return `Clarification ${boundedStep} of ${targetFollowups}`;
  }, [flowState, followupStep, targetFollowups]);

  const handleConfigChange = (field) => (e) => {
    setConfig((prev) => ({ ...prev, [field]: e.target.value }));
  };

  const handleGenerateQuestions = async (e) => {
    e.preventDefault();
    setError('');
    setQuestions([]);
    setCurrentIndex(0);
    setMainAnswer('');
    setFlowState(null);
    setFollowupAnswers({});
    setFinalResult(null);
    setFollowupPairs([]);
    setRepeatState(null);

    if (!config.topic || !config.username) {
      setError('Please fill in topic and username to generate questions.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/questions/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: config.topic,
          language: config.language,
          count: 10,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }

      const data = await res.json();
      setQuestions(data.questions || []);
      setCurrentIndex(0);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Something went wrong while generating questions.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitMain = async (e) => {
    e.preventDefault();
    if (!hasQuestions) return;

    setError('');
    setFinalResult(null);
    setFlowState(null);
    setFollowupAnswers({});
    setFollowupPairs([]);
    setRepeatState(null);

    if (!mainAnswer.trim()) {
      setError('Please write an answer before submitting.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/answer/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: config.topic,
          user: config.username,
          question: currentQuestion,
          main_answer: mainAnswer,
          language: config.language,
          question_index: currentIndex,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }

      const data = await res.json();
      const nextState = {
        ...data,
        follow_ups: data.follow_ups || [],
        answer_id: data.answer_id,  // Store for follow-up submissions
      };
      setFlowState(nextState);

      // No initial evaluation - always needs follow-ups
      // Evaluation will happen after all 8 follow-ups are answered
    } catch (err) {
      console.error(err);
      setError(err.message || 'Something went wrong while submitting the answer.');
    } finally {
      setLoading(false);
    }
  };

  const handleFollowupAnswerChange = (questionText) => (e) => {
    const value = e.target.value;
    setFollowupAnswers((prev) => ({ ...prev, [questionText]: value }));
  };

  const handleSubmitFollowups = async () => {
    if (!flowState || !flowState.needs_followups) return;

    setError('');
    setLoading(true);

    const currentFollowup = currentFollowupQuestion;
    if (!currentFollowup) {
      setLoading(false);
      return;
    }

    // No need to check - we always need exactly 8 follow-ups

    const answerText = (followupAnswers[currentFollowup] || '').trim();
    if (!answerText) {
      setError('Please answer the follow-up question before continuing.');
      setLoading(false);
      return;
    }

    const nextPairs = [
      ...followupPairs,
      { question: currentFollowup, answer: answerText },
    ];

    try {
      const res = await fetch(`${API_BASE}/answer/continue/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: config.topic,
          user: config.username,
          question: currentQuestion,
          main_answer: mainAnswer,
          language: config.language,
          followup_pairs: nextPairs,
          target_followups: targetFollowups,
          answer_id: flowState?.answer_id,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }

      const data = await res.json();
      setFollowupPairs(nextPairs);

      if (data.needs_followups) {
        setFlowState({
          ...data,
          needs_followups: true,
          follow_ups: data.follow_ups || [],
          initial_score: flowState?.initial_score ?? data.initial_score,
          answer_id: flowState?.answer_id ?? data.answer_id,
        });
        setFollowupAnswers({});
        setRepeatState(null);
      } else {
        const finalState = {
          ...data,
          needs_followups: false,
          initial_score: flowState?.initial_score ?? data.initial_score,
        };
        setFlowState(finalState);
        setFollowupAnswers({});
        setFinalResult({
          score: data.average_score ?? data.final_score,
          originalScore: data.original_score,
          followupScores: data.followup_scores || [],
          averageScore: data.average_score ?? data.final_score,
          feedback: data.feedback,
          initialScore: finalState.initial_score,
        });
        setRepeatState(null);
      }
    } catch (err) {
      console.error(err);
      setError(err.message || 'Something went wrong while continuing follow-ups.');
    } finally {
      setLoading(false);
    }
  };

  const handleNextQuestion = () => {
    if (!hasQuestions || !finalResult) return;
    if (isLastQuestion) return;

    setCurrentIndex((prev) => prev + 1);
    setMainAnswer('');
    setFlowState(null);
    setFollowupAnswers({});
    setFollowupPairs([]);
    setFinalResult(null);
    setError('');
    setRepeatState(null);
  };
  const handleResetAll = () => {
    setConfig(INITIAL_CONFIG);
    setQuestions([]);
    setCurrentIndex(0);
    setMainAnswer('');
    setFlowState(null);
    setFollowupAnswers({});
    setFollowupPairs([]);
    setFinalResult(null);
    setError('');
    setRepeatState(null);
  };

  const handleRepeatQuestion = async () => {
    const questionToRepeat = currentFollowupQuestion || currentQuestion;
    if (!questionToRepeat) return;

    try {
      const res = await fetch(`${API_BASE}/question/repeat/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: questionToRepeat }),
      });

      if (!res.ok) {
        throw new Error('Unable to repeat the question right now.');
      }

      const data = await res.json();
      setRepeatState({
        question: data.repeat_prompt || questionToRepeat,
        note:
          data.message ||
          'Repeating the last question so you can add more color before we continue.',
        timestamp: Date.now(),
      });
    } catch (err) {
      console.error(err);
      setRepeatState({
        question: questionToRepeat,
        note: 'Repeating locally because the server could not be reached.',
        timestamp: Date.now(),
      });
    }
  };

  return (
    <div className="chat-page">
      <header className="chat-header">
        <h1>Your Auditor – Practice Session</h1>
        <p>
          Practice answering topic questions. Low-scoring answers get guided follow-ups to help you
          improve.
        </p>
      </header>

      <main className="chat-main">
        <section className="card conversation-card">
          <h2>Conversation</h2>
          <p>Chat with the evaluator across 10 questions for your chosen topic.</p>

          {hasQuestions ? (
            <>
              <div className="question-progress">
                Question {currentIndex + 1} of {questions.length}
              </div>

              <div className="chat-thread">
                {currentQuestion && (
                  <div className="bubble-row">
                    <div className="bubble bubble-system">
                      <strong>Consultant prompt:</strong> {currentQuestion}
                    </div>
                  </div>
                )}

                {mainAnswer && (
                  <div className="bubble-row">
                    <div className="bubble bubble-user">
                      <strong>Your answer:</strong> {mainAnswer}
                    </div>
                  </div>
                )}

                {followupPairs.map((pair, idx) => (
                  <div className="followup-thread-block" key={`${pair.question}-${idx}`}>
                    <div className="bubble-row">
                      <div className="bubble bubble-system">
                        <strong>Follow-up {idx + 1}:</strong> {pair.question}
                      </div>
                    </div>
                    <div className="bubble-row">
                      <div className="bubble bubble-user">
                        <strong>Your clarification:</strong> {pair.answer}
                      </div>
                    </div>
                  </div>
                ))}

                {flowState && flowState.needs_followups && (
                  <div className="bubble-row">
                    <div className="bubble bubble-system">
                      <strong>Progress</strong>
                      <br />
                      <span>{followupProgressLabel}</span>
                      <br />
                      <span className="bubble-note">
                        No evaluation yet. After all {targetFollowups} follow-ups are answered, I'll evaluate your original answer and all follow-ups together.
                      </span>
                    </div>
                  </div>
                )}

                {flowState?.needs_followups && currentFollowupQuestion && (
                  <div className="bubble-row">
                    <div className="bubble bubble-system">
                      <strong>{followupProgressLabel}</strong>
                      <br />
                      {currentFollowupQuestion}
                      {flowState.consultant_note && (
                        <>
                          <br />
                          <span className="bubble-note">{flowState.consultant_note}</span>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {repeatState && (
                  <div className="bubble-row">
                    <div className="bubble bubble-system bubble-repeat">
                      <strong>Repeat:</strong> {repeatState.question}
                      {repeatState.note && (
                        <>
                          <br />
                          <span className="bubble-note">{repeatState.note}</span>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {!flowState?.needs_followups && finalResult && (
                  <div className="bubble-row">
                    <div className="bubble bubble-system">
                      <strong>Final Average Score:</strong> {finalResult.averageScore ?? finalResult.score}/10
                      {typeof finalResult.originalScore === 'number' && (
                        <>
                          <br />
                          <span>Original answer: {finalResult.originalScore}/10</span>
                        </>
                      )}
                      {finalResult.followupScores && finalResult.followupScores.length > 0 && (
                        <>
                          <br />
                          <span>
                            Follow-up scores: {finalResult.followupScores.map((s, i) => `Q${i + 1}: ${s}/10`).join(', ')}
                          </span>
                        </>
                      )}
                      {finalResult.feedback && (
                        <>
                          <br />
                          <br />
                          <span>{finalResult.feedback}</span>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {flowState?.needs_followups && (
                  <div className="bubble-row">
                    <div className="bubble bubble-system">
                      The consultant is still gathering detail. Provide richer context before we move
                      to the next main question.
                    </div>
                  </div>
                )}
              </div>

              <form onSubmit={handleSubmitMain} className="form-grid chat-input-form">
                <div className="field field-full">
                  <label>Your answer</label>
                  <textarea
                    rows={4}
                    value={mainAnswer}
                    onChange={(e) => setMainAnswer(e.target.value)}
                    onKeyDown={preventPlainEnter}
                    placeholder="Type your answer here. Use Shift+Enter for a new line."
                  />
                </div>

                <div className="actions">
                  <button type="submit" disabled={loading}>
                    {loading ? 'Scoring…' : 'Submit answer'}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={handleNextQuestion}
                    disabled={!finalResult || isLastQuestion}
                  >
                    Next question
                  </button>
                </div>
              </form>

              {flowState?.needs_followups && (
                <div className="followups">
                  <p>
                    I need to ask you {targetFollowups} clarification questions before I can evaluate your answer. 
                    After you answer all {targetFollowups} follow-ups, I'll evaluate your original answer and all follow-ups together.
                  </p>
                  <p className="followup-status">
                    {followupProgressLabel}
                    {flowState.consultant_note ? ` — ${flowState.consultant_note}` : ''}
                  </p>
                  {currentFollowupQuestion && (
                    <div className="followup-item">
                      <p className="followup-question">{currentFollowupQuestion}</p>
                      <textarea
                        rows={3}
                        value={followupAnswers[currentFollowupQuestion] || ''}
                        onChange={handleFollowupAnswerChange(currentFollowupQuestion)}
                        onKeyDown={preventPlainEnter}
                        placeholder="Your follow-up answer (Shift+Enter for newline)..."
                      />
                      <div className="repeat-controls">
                        <button
                          type="button"
                          className="tertiary"
                          onClick={handleRepeatQuestion}
                          disabled={loading}
                        >
                          Repeat last question
                        </button>
                        <span className="repeat-hint">Shift+Enter to add more detail.</span>
                      </div>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleSubmitFollowups}
                    disabled={loading}
                    className="primary"
                  >
                    {loading ? 'Continuing…' : 'Send follow-up'}
                  </button>

                  {finalResult && (
                    <div className="final-panel">
                      <p>
                        <strong>Final Average Score:</strong> {finalResult.averageScore ?? finalResult.score}/10
                      </p>
                      {typeof finalResult.originalScore === 'number' && (
                        <p>
                          <strong>Original:</strong> {finalResult.originalScore}/10
                        </p>
                      )}
                      {finalResult.followupScores && finalResult.followupScores.length > 0 && (
                        <p>
                          <strong>Follow-ups:</strong> {finalResult.followupScores.map((s, i) => `Q${i + 1}: ${s}/10`).join(', ')}
                      </p>
                      )}
                      {finalResult.feedback && (
                        <p className="feedback">
                          <strong>Feedback:</strong> {finalResult.feedback}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="muted">Start by configuring your session below and generating questions.</p>
          )}
        </section>

        <section className="card config-card">
          <h2>Session setup</h2>
          <p className="muted">
            Choose a topic and username, then generate 10 questions to start your practice session.
          </p>
          <form onSubmit={handleGenerateQuestions} className="form-grid">
            <div className="field">
              <label>Username</label>
              <input
                type="text"
                value={config.username}
                onChange={handleConfigChange('username')}
                placeholder="user-123"
              />
            </div>

            <div className="field">
              <label>Topic</label>
              <input
                type="text"
                value={config.topic}
                onChange={handleConfigChange('topic')}
                placeholder="e.g. Flutter"
              />
            </div>

            <div className="field">
              <label>Language</label>
              <select value={config.language} onChange={handleConfigChange('language')}>
                <option value="en">English</option>
              </select>
            </div>

            <div className="actions">
              <button type="submit" disabled={loading}>
                {loading ? 'Generating…' : 'Generate 10 questions'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={handleResetAll}
                disabled={loading}
              >
                Reset session
              </button>
            </div>
          </form>

          <div className="question-list">
            <h3>Questions in this session</h3>
            {hasQuestions ? (
              <ol>
                {questions.map((q, idx) => (
                  <li key={idx} className={idx === currentIndex ? 'current-question-item' : ''}>
                    <span className="question-number">{idx + 1}.</span>
                    <span>{q}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">No questions yet. Generate a set to begin.</p>
            )}
          </div>

          {error && <p className="error-text">{error}</p>}
        </section>
      </main>
    </div>
  );
}

export default ChatPage;



import { useState } from 'react';
import { FootnoteRefs } from '../../components/Footnotes';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Checkbox, Radio } from '../../components/ui/Choice';
import { formatPercent } from '../../copy/format';
import { ru } from '../../copy/ru';
import { gradeQuiz, type QuizGradeResult, type QuizQuestionResult } from '../../education/grading';
import { todayIso } from '../../education/progress';
import type { LessonModule, QuizQuestion } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import styles from './LessonQuiz.module.css';

const t = ru.lesson;

interface QuestionProps {
  number: number;
  question: QuizQuestion;
  selected: string[];
  onSelect: (optionIds: string[]) => void;
  result: QuizQuestionResult | undefined;
}

function Question({ number, question, selected, onSelect, result }: QuestionProps) {
  const multiple = question.type === 'multi_choice';
  const Choice = multiple ? Checkbox : Radio;
  const toggle = (id: string) => {
    if (!multiple) return onSelect([id]);
    onSelect(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };
  return (
    <fieldset
      className={styles.question}
      data-testid={tid('quiz-{questionId}', { questionId: question.question_id })}
    >
      <legend>{`${t.quizQuestion(number, question.prompt)} `}</legend>
      {question.options.map((option) => (
        <Choice
          key={option.id}
          name={question.question_id}
          checked={selected.includes(option.id)}
          disabled={result !== undefined}
          onChange={() => toggle(option.id)}
        >
          {`${option.id}. ${option.text} `}
        </Choice>
      ))}
      {result && (
        <div className={styles.answer} data-correct={result.fullyCorrect}>
          <strong>{`${result.fullyCorrect ? t.right : t.wrong(result.score * 100)} `}</strong>
          <p>
            {`${question.explanation} `}
            <FootnoteRefs claimIds={question.claim_ids} />
          </p>
          <p className="small muted">{t.correctAnswers(result.correctIds)}</p>
        </div>
      )}
    </fieldset>
  );
}

/** Questions of a lesson. The given answers are kept until the check, so the quiz can be left and continued. */
export function LessonQuiz({ module }: { module: LessonModule }) {
  const { progress, actions } = useProgress();
  const { module_id: moduleId } = module;
  const [answers, setAnswers] = useState<Record<string, string[]>>(progress.quizDrafts[moduleId] ?? {});
  const [result, setResult] = useState<QuizGradeResult | null>(null);

  const answer = (questionId: string, optionIds: string[]) => {
    const { [questionId]: _, ...others } = answers;
    const next = optionIds.length > 0 ? { ...others, [questionId]: optionIds } : others;
    setAnswers(next);
    actions.saveQuizDraft(moduleId, next);
  };
  const submit = () => {
    const graded = gradeQuiz(module, answers);
    setResult(graded);
    actions.recordQuizResult({ module, result: graded, date: todayIso() });
  };
  const retry = () => {
    setAnswers({});
    setResult(null);
  };

  return (
    <Card title={t.quiz} id="lesson-quiz" tabIndex={-1} data-testid={tid('lesson-quiz')}>
      <div className="stack-lg">
        <p className="small muted">{t.quizHint}</p>
        {module.quiz.map((question, i) => (
          <Question
            key={question.question_id}
            number={i + 1}
            question={question}
            selected={answers[question.question_id] ?? []}
            onSelect={(ids) => answer(question.question_id, ids)}
            result={result?.results.find((r) => r.question_id === question.question_id)}
          />
        ))}
        <div className="row">
          {result ? (
            <Button onClick={retry} data-testid={tid('quiz-retry')}>
              {t.retry}
            </Button>
          ) : (
            <Button variant="primary" onClick={submit} data-testid={tid('quiz-submit')}>
              {t.check}
            </Button>
          )}
          {result && (
            <div className="row" role="status" data-testid={tid('quiz-result')}>
              <strong>{formatPercent(result.percentage)}</strong>
              <span className="muted">{t.correctCount(result.correctCount, result.totalQuestions)}</span>
              <Badge tone={result.passed ? 'success' : 'warning'}>
                {result.passed ? t.quizPassed : t.quizFailed}
              </Badge>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

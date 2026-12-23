import { type NeedsYouItem, stateLabel, waitingOn } from "../lib/runs.js";
import { Link } from "../lib/useRoute.js";
import { ReplyForm, type PostReply } from "./ReplyForm.js";

export const QUESTION_LABEL = "Question for you";
export const SHOW_QUESTION_LABEL = "Show question";

/** The accordion summary: the plain label, or the label pluralised with the count when several questions are open. */
export function showQuestionLabel(count: number): string {
  return count > 1 ? `Show questions (${count})` : SHOW_QUESTION_LABEL;
}

/** The strip at the top of the board listing every run that waits on the human. A run waiting on a question shows a collapsed accordion holding the question text, and a reply box. */
export function NeedsYou(props: { items: NeedsYouItem[]; post?: PostReply; onReplied?: (projectSlug: string) => void }) {
  if (props.items.length === 0) return null;
  return (
    <section className="needs-you" aria-label="Needs you">
      <h2>Needs you ({props.items.length})</h2>
      <ul>
        {props.items.map(({ projectSlug, task, run }) => {
          const waiting = waitingOn(run);
          const questions = run.openQuestions ?? [];
          return (
            <li key={`${projectSlug}/${task.taskId}`}>
              <Link to={{ page: "task", project: projectSlug, taskId: task.taskId }}>{task.taskId}</Link>
              <span className="chip chip-project">{projectSlug}</span>
              <span className="chip chip-needs-you">{waiting === "question" ? QUESTION_LABEL : stateLabel(run)}</span>
              <span>{task.title}</span>
              {waiting === "question" ? (
                <div className="needs-you-question">
                  <details className="needs-you-question-details">
                    <summary>{showQuestionLabel(questions.length)}</summary>
                    {questions.map((q) => (
                      <p key={q.id} className="question-text">
                        {q.question}
                      </p>
                    ))}
                  </details>
                  <ReplyForm key={run.id} runId={run.id} post={props.post} onReplied={() => props.onReplied?.(projectSlug)} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

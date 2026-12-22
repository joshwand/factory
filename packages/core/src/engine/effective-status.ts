import type { Statement } from "../store/store.js";
import { replacementIndex } from "./replacements.js";
import { CLAIMS_MET, STATEMENT_AUTHOR, STATEMENT_KIND, VERDICT_STATUS, statementRole } from "./constants.js";

/** What one should stands at in one round, and the verdict that decided it. */
export interface EffectiveStatus {
  /** The ref of the should. */
  should: string;
  /** The status the should stands at this round. */
  status: string;
  /** The ref of the verdict the status comes from; undefined when nobody judged the should. */
  verdict: string | undefined;
  /** The refs that replaced the should, when its status is `replaced`. */
  replacedBy?: string[];
}

/** Whether a status says the should is met: a pass or a qualified pass. */
const isMet = (status: string | null): boolean => CLAIMS_MET.some((met) => met === status);

/** The roles whose disagreement with verify's verdict overrides it. */
const OVERRIDING_ROLES: readonly string[] = [STATEMENT_AUTHOR.factory, STATEMENT_AUTHOR.review];

/**
 * One effective status per should of the round (run-statements.md, Shoulds): verify's verdict on the should in
 * the round, unless a verdict by factory or review in the same round, replying to the should or to verify's
 * verdict, gives a status that is not a met status while verify's was one. Then the should is not met and the
 * disagreeing verdict is cited. A should with no verify verdict in the round is not reported. A verdict from
 * another round never counts, because verify judges every should again each round. `statements` is the run's
 * rows of every round; shoulds written in an earlier round still apply.
 *
 * A should counts from the round after the one its replacement or withdrawal was written in. In the round of
 * the change the old should is `replaced` or `withdrawn` and a should that replaces another is `not yet judged`,
 * whatever verify said; in later rounds the old one is left out and the new one is judged as usual.
 */
export function effectiveStatuses(statements: readonly Statement[], round: number): EffectiveStatus[] {
  const verdicts = statements.filter((s) => s.kind === STATEMENT_KIND.verdict && s.round === round);
  const index = replacementIndex(statements, round);
  return statements
    .filter((s) => s.kind === STATEMENT_KIND.should && s.round <= round)
    .filter((s) => {
      const changedIn = Math.min(index.replacedBy.get(s.ref)?.round ?? Number.POSITIVE_INFINITY, index.withdrawn.get(s.ref)?.round ?? Number.POSITIVE_INFINITY);
      return changedIn >= round;
    })
    .map((should): EffectiveStatus => {
      const replaced = index.replacedBy.get(should.ref);
      if (replaced) return { should: should.ref, status: VERDICT_STATUS.replaced, verdict: undefined, replacedBy: [...replaced.refs] };
      if (index.withdrawn.has(should.ref)) return { should: should.ref, status: VERDICT_STATUS.withdrawn, verdict: undefined };
      if (should.round === round && should.replaces.length > 0) return { should: should.ref, status: VERDICT_STATUS.notYetJudged, verdict: undefined };
      const verify = verdicts.find((v) => statementRole(v.author) === STATEMENT_AUTHOR.verify && v.replyTo.includes(should.ref));
      if (!verify) return { should: should.ref, status: VERDICT_STATUS.notReported, verdict: undefined };
      const verifyMet = isMet(verify.status);
      const disagreement = verifyMet
        ? verdicts.find(
            (v) =>
              OVERRIDING_ROLES.includes(statementRole(v.author)) &&
              (v.replyTo.includes(should.ref) || v.replyTo.includes(verify.ref)) &&
              !isMet(v.status),
          )
        : undefined;
      if (disagreement) return { should: should.ref, status: VERDICT_STATUS.notMet, verdict: disagreement.ref };
      return { should: should.ref, status: verify.status ?? VERDICT_STATUS.notReported, verdict: verify.ref };
    });
}

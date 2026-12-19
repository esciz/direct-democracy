"use client";

import { ArrowRight, ChevronLeft, Vote } from "lucide-react";
import styles from "./civic-home.module.css";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { VoteCard } from "@/components/domain/vote-card";
import type { VoteQuestionCardSummary } from "@/types/domain";

type HomeVotePreviewPaneProps = {
  questions: VoteQuestionCardSummary[];
  canVote: boolean;
  guest: boolean;
  unavailable: boolean;
};

function withQueueProgress(questions: VoteQuestionCardSummary[]) {
  return questions.map((question, index) => ({
    ...question,
    onboardingPosition: index + 1,
    onboardingTotal: questions.length,
  }));
}

export function HomeVotePreviewPane({ questions, canVote, guest, unavailable }: HomeVotePreviewPaneProps) {
  const [queuedQuestions, setQueuedQuestions] = useState(() => withQueueProgress(questions));
  const [currentQuestionId, setCurrentQuestionId] = useState<string | null>(
    () => questions.find((question) => !question.userAnswer)?.id ?? questions[0]?.id ?? null,
  );

  useEffect(() => {
    const nextQuestions = withQueueProgress(questions);
    setQueuedQuestions(nextQuestions);
    setCurrentQuestionId(nextQuestions.find((question) => !question.userAnswer)?.id ?? nextQuestions[0]?.id ?? null);
  }, [questions]);

  const currentIndex = queuedQuestions.findIndex((question) => question.id === currentQuestionId);
  const currentQuestion = currentIndex >= 0 ? queuedQuestions[currentIndex] : null;
  const unansweredCount = useMemo(
    () => queuedQuestions.filter((question) => !question.userAnswer).length,
    [queuedQuestions],
  );
  const answeredCount = queuedQuestions.length - unansweredCount;
  const progressPercent = queuedQuestions.length ? Math.round((answeredCount / queuedQuestions.length) * 100) : 0;

  function moveToPreviousQuestion() {
    setCurrentQuestionId((currentId) => {
      if (currentIndex <= 0) {
        return currentId;
      }

      return queuedQuestions[currentIndex - 1]?.id ?? currentId;
    });
  }

  function moveToNextQuestion() {
    setCurrentQuestionId((currentId) => {
      if (currentIndex < 0) {
        return currentId;
      }

      const nextUnanswered = queuedQuestions.find((question, index) => index > currentIndex && !question.userAnswer);
      if (nextUnanswered) {
        return nextUnanswered.id;
      }

      return queuedQuestions[Math.min(currentIndex + 1, queuedQuestions.length - 1)]?.id ?? currentId;
    });
  }

  function handleVoteRecorded(updatedQuestion: VoteQuestionCardSummary) {
    const nextQuestions = withQueueProgress(
      queuedQuestions.map((question) => (question.id === updatedQuestion.id ? { ...updatedQuestion } : question)),
    );
    setQueuedQuestions(nextQuestions);
  }

  if (!queuedQuestions.length || !currentQuestion) {
    return (
      <div className={styles.section}>
        <div className={styles.sectionTitle}><h2>Vote</h2><Vote aria-hidden /></div>
        <h3>{unavailable ? "The daily queue is temporarily unavailable." : "No active questions are waiting right now."}</h3>
        <p>Explore reviewed civic questions, their sources and voting history. In-app votes express public opinion and do not cast a government ballot.</p>
        <div className={styles.actions}><Link href="/voting">Open voting center →</Link><Link href="/actions">Browse action cards →</Link></div>
      </div>
    );
  }

  return (
    <div className={styles.queue}>
      <VoteCard
        key={currentQuestion.id}
        question={currentQuestion}
        compact
        home={{ guest, index: currentIndex+1, total: queuedQuestions.length }}
        returnPath="/"
        canAnswer={canVote}
        onVoteRecorded={handleVoteRecorded}
        onAdvance={moveToNextQuestion}
        autoAdvance
      />
      <div className={styles.queueControls}>
        <Link href="/voting">View all votes</Link>
        <span aria-label={answeredCount+" answered"} title={progressPercent+"% answered"}>{answeredCount} answered</span>
        <button type="button" onClick={moveToPreviousQuestion} disabled={currentIndex === 0} aria-label="Previous question"><ChevronLeft size={17}/></button>
        {currentIndex < queuedQuestions.length - 1 ?
          <button type="button" onClick={moveToNextQuestion}>{currentQuestion.userAnswer ? "Next" : "Skip"}<ArrowRight size={16}/></button>
          : <Link href="/voting">More <ArrowRight size={16}/></Link>}
      </div>
    </div>
  );
}

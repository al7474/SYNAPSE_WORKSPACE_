"use client";

import type { ComponentProps, FormEvent } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmailVerificationBanner } from "@/components/auth/email-verification-banner";
import { DeleteNoteDialog } from "@/components/workspace/delete-note-dialog";
import { ToastViewport } from "@/components/workspace/toast-viewport";
import { WorkspaceContent } from "@/components/workspace/workspace-content";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { WorkspaceSidebar } from "@/components/workspace/workspace-sidebar";
import { ProfileSettingsDialog } from "@/components/workspace/profile-settings-dialog";
import { MIN_AGENT_QUESTION_LENGTH } from "@/hooks/use-workspace-agent";

type WorkspaceShellProps = {
  emailVerification?: ComponentProps<typeof EmailVerificationBanner>;
  header: ComponentProps<typeof WorkspaceHeader>;
  profileSettings?: ComponentProps<typeof ProfileSettingsDialog>;
  sidebar: ComponentProps<typeof WorkspaceSidebar>;
  content: ComponentProps<typeof WorkspaceContent>;
  askBar: {
    question: string;
    isAsking: boolean;
    onQuestionChange: (value: string) => void;
    onAsk: () => void;
  };
  deleteDialog: ComponentProps<typeof DeleteNoteDialog>;
  toasts: ComponentProps<typeof ToastViewport>["toasts"];
};

export function WorkspaceShell({ emailVerification, header, profileSettings, sidebar, content, askBar, deleteDialog, toasts }: WorkspaceShellProps) {
  const canAsk = askBar.question.trim().length >= MIN_AGENT_QUESTION_LENGTH && !askBar.isAsking;

  const handleAskSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (canAsk) {
      askBar.onAsk();
    }
  };

  return (
    <main className="flex h-dvh min-h-0 min-w-0 flex-col overflow-hidden bg-background font-mono text-foreground">
      <WorkspaceHeader {...header} />
      {emailVerification && <EmailVerificationBanner {...emailVerification} />}

      <div className="shrink-0 border-b border-overlay/10 px-4 pb-inset pt-3">
        <form
          className="flex h-control items-center gap-3 border border-overlay/10 bg-card-translucent/40 pl-inset-lg pr-1"
          onSubmit={handleAskSubmit}
        >
          <Sparkles size={16} className="shrink-0 text-primary" aria-hidden="true" />
          <Input variant="unstyled"
            value={askBar.question}
            onChange={(event) => askBar.onQuestionChange(event.target.value)}
            placeholder="Ask about your projects, e.g. What do I have related to Docker?"
            aria-label="Ask the workspace assistant"
            maxLength={500}
            className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
          <Button variant="default" size="sm" type="submit" className="h-7 shrink-0" disabled={!canAsk}>
            {askBar.isAsking ? "Asking..." : "Ask"}
          </Button>
        </form>
      </div>

      <div className="relative flex min-h-0 min-w-0 flex-1">
        <WorkspaceSidebar {...sidebar} />
        <WorkspaceContent {...content} />
      </div>

      <DeleteNoteDialog {...deleteDialog} />
      {profileSettings?.open && <ProfileSettingsDialog {...profileSettings} />}
      <ToastViewport toasts={toasts} />
    </main>
  );
}
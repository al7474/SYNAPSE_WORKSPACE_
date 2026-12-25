# Synapse Workspace: Your Intelligent Second Brain

Synapse Workspace is a note-taking application designed especially for developers and tech students that works in a simple, fast, and automatic way. Here is how you experience it from the very first moment as a user:

---

### 1. Zero-Friction Guest Access (Try Without an Account)
Forget long registration forms or having to verify your email just to test the app. 
* **One-Click Demo:** Click **"Enter Demo Mode"** to instantly enter an isolated workspace.
* **Temporary Session:** The backend creates a temporary guest session with an expiring secure cookie. No password or personal data is required.
* **Full Control:** Use **"Delete demo workspace"** to permanently remove the boards and notes created during the demo.

### 2. Account Access

* **Registration and login:** Account passwords are validated and hashed by the backend. Registration creates an expiring `HttpOnly` session cookie and opens the workspace immediately; if the email is already registered, the form reports that account and asks you to sign in instead.
* **Email verification:** After registration, Synapse sends a single-use verification link. The link is consumed with a protected `POST` request. Email verification is currently informational: private and shared boards, notes, sharing, and collaborator access remain available while verification is pending. Local development can use the console email provider, which prints the link in the backend log.
* **Password recovery:** The recovery form always returns the same response whether an email exists or not. A valid, single-use reset link replaces the password and signs out existing sessions.
* **Session protection:** Mutating browser requests use a CSRF token and all account sessions are revoked immediately by logout, password reset, or an authenticated password change. The implementation uses opaque server-side sessions rather than JWTs.
* **Production email:** A delivery provider such as Resend or SMTP is required to send real messages. Email verification is intended for every registered address; the next production rollout will use a verified Resend sending domain so test-mode account-only recipient restrictions no longer apply. It does not perform password hashing or token validation; those controls stay in the backend.

### 3. A Super Smooth & Modern Editor
You will write your notes in an editor heavily inspired by Notion. You can organize your content by blocks, create paragraphs, lists, headers, and—most importantly—**code blocks with syntax highlighting** so your programming notes and snippets are incredibly clean and easy to read.

### 4. Invisible & Automatic Saving
As you type, the app automatically saves your progress in the background every two to three seconds. You do not have to look for a save button; you will never lose your information if your tab closes or your connection drops. A subtle indicator on the screen always confirms when your workspace is fully synced and safe in the database.

### 5. Project Goals and Subtasks
Treat each note title as a project's goal or intended outcome. Use **Add Goal** to insert an H3 heading and **Add subtask** to insert a checkable list item. Press Enter in a checklist item to continue the subtask list. The note shows its subtask progress and becomes **Completed** automatically when it has at least one subtask and every checkbox is checked. A goal with no subtasks remains **Not started**. In the editor, type `/` for the compact block menu with headings, paragraphs, lists, and checklists; use it for additional context, requirements, code, or other details.

To skip the manual setup, choose **Create from Document** in a board. Paste text or upload a `.txt`, `.md`, `.pdf`, or `.docx` file (up to 5 MB). The AI creates a note whose title summarizes the document, with each goal as an H3 section and its subtasks as checklist items. You can edit the result like any other note. If the AI service is unavailable, the original text is saved as the note instead.

### 6. Organizing Notes
Boards group related notes. Drag note cards by their grip to arrange them within a board; the order is saved with the board and synchronized for its collaborators. To delete a note, open it and choose **Delete**, or drag its card to the delete area that appears while dragging. Both options ask for confirmation before permanently deleting the note. New notes appear at the top. Reordering is available when the full board list is shown.

### 7. The Workspace Assistant
The bar at the top of the workspace is an AI assistant that searches all of your projects (boards) and notes at once. Ask a question in your own words, such as *"What do I have related to Docker?"*, and press **Ask**. Instead of matching exact words, the assistant searches by the meaning of what you ask.

> **Example:** If you have a note about Docker commands and you ask *"how do I package my application using containers?"*, the assistant will understand the concept and find that Docker note, even if you never wrote the word "container" inside it. It searches by the **meaning behind your words**, not just exact text matches.

Each answer includes:
* **Numbered citations:** select a citation or a note in the **Sources** list to open it, even if it belongs to a different project. Closing the note returns you to the conversation.
* **Related projects:** cards for the projects that match your question, with their related notes and how many goals are completed. Select a card to open the project.
* **Recommended project:** select **Open {project}** to jump to the project the assistant recommends.

* **Follow-up questions:** ask things like *"Which of those are still pending?"*; the assistant remembers the last few questions of the conversation. Select **New conversation** to start over, or **Back to board** to return to your current project.
* **Read-only:** the assistant only reads your workspace; it never creates, edits, or deletes notes.
* **When the AI is busy:** if the AI models are temporarily unavailable, the assistant still lists the related notes and projects it found so you can open them yourself. If semantic search is unavailable too, it shows projects that match by name.

### 8. Developer-Focused Sharing (Async Collaboration)
Need to share a complex configuration file, a deployment guide, or study notes with your team? Synapse allows you to collaborate without the bloat. 
* **Public Links:** Instantly generate a secure, read-only public URL for any note to share with external developers.
* **Shared Workspaces:** Invite team members to your workspace via email to build a shared internal knowledge base, ensuring everyone stays on the same page while keeping your personal workspaces strictly private.

### 9. Interruption-Free & Secure
If the AI service that analyzes your notes gets saturated, fails, or lags due to external connection issues, your writing experience is never interrupted. Your notes will save normally in the database the traditional way, and the system will queue them to be analyzed by the AI as soon as the service is fully restored. This ensures the editor remains lightning-fast and responsive at all times. 
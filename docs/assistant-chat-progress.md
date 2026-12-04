# Assistant progress and interrupted responses

The business chat streams `progress` events alongside text and workflow cards. Labels describe the operation in French (client search, period calculation, invoice creation, email preparation). The current label appears in an accessible status region while the request runs; it does not add buttons or permanent progress messages to the conversation.

Tool results determine completion labels. Preparing an email, payment or correction never claims that it was sent or applied. Uncertain invoice creation points back to the existing action instead of claiming success or creating a replacement.

Terminal `notice` events explain provider failures, response-length limits, tool-step limits, unavailable operations and history-save failures. Their text includes verified results and the next step. Server notices are appended to the answer and saved with partial text when history storage is available. A failed conversation-list update is distinguished from a failed message save.

The browser retains received text, queued text and workflow cards after a broken or malformed stream. If the server could not send a terminal notice, the browser adds a connection-interruption note asking the user to reopen the conversation before retrying a write. This local connection note is not itself saved to server history.

Disconnecting the browser does not rerun tools. The running request attempts to finish and persist its answer even when its reader has disconnected. This is best-effort request execution, not a durable background-job guarantee; uncertain actions still use their existing recovery workflow.

No database migration is introduced. Automated checks mock the model, database and business writes; they cover ordered progress events, prepared versus executed actions, partial text preservation, SSE chunk boundaries, malformed frames, tool/output limits, history errors and client disconnection after a completed write.

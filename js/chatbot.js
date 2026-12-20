// EcoSort AI Recycling Assistant Chatbot
// Self-mounts across all pages and communicates securely via POST /api/chat.

(function () {
    const CHAT_STORAGE_KEY = 'ecosort_chat_history';

    const SUGGESTED_QUESTIONS = [
        'How do I recycle plastic bottles?',
        'Are fruit peels biodegradable?',
        'How should I dispose of cardboard?',
        'Why is waste segregation important?'
    ];

    const WELCOME_MESSAGE =
        'Hi! I am your EcoSort AI Recycling Assistant. Ask me how to sort, recycle, compost, or safely dispose of any item.';

    function loadConversation() {
        try {
            const raw = sessionStorage.getItem(CHAT_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function saveConversation(messages) {
        try {
            sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-20)));
        } catch {
            // Ignore storage unavailability
        }
    }

    /**
     * Safely renders plain text with simple line breaks and bullet lists into DOM nodes.
     */
    function renderMessageContent(container, text) {
        const lines = String(text || '').split(/\r?\n/);
        let currentList = null;

        function flushList() {
            if (currentList) {
                container.appendChild(currentList);
                currentList = null;
            }
        }

        function appendInlineBold(parent, segment) {
            const parts = segment.split(/(\*\*[^*]+\*\*)/g);
            parts.forEach((part) => {
                if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
                    const strong = document.createElement('strong');
                    strong.textContent = part.slice(2, -2);
                    parent.appendChild(strong);
                } else if (part) {
                    parent.appendChild(document.createTextNode(part));
                }
            });
        }

        lines.forEach((rawLine) => {
            const line = rawLine.trim();
            if (!line) {
                flushList();
                return;
            }

            const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
            if (bulletMatch) {
                if (!currentList) {
                    currentList = document.createElement('ul');
                    currentList.className = 'chat-msg-list';
                }
                const li = document.createElement('li');
                appendInlineBold(li, bulletMatch[1]);
                currentList.appendChild(li);
            } else {
                flushList();
                const p = document.createElement('p');
                appendInlineBold(p, line);
                container.appendChild(p);
            }
        });

        flushList();
    }

    function createWidgetMarkup() {
        const wrapper = document.createElement('div');
        wrapper.className = 'chatbot-root';
        wrapper.innerHTML = `
      <button
        type="button"
        class="chatbot-launcher"
        id="ecosort-chat-toggle"
        aria-expanded="false"
        aria-controls="ecosort-chat-panel"
        aria-label="Open EcoSort AI Recycling Assistant"
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span class="chatbot-launcher-label">Eco Assistant</span>
      </button>

      <section
        class="chatbot-panel"
        id="ecosort-chat-panel"
        role="dialog"
        aria-modal="false"
        aria-labelledby="ecosort-chat-title"
        hidden
      >
        <header class="chatbot-header">
          <div class="chatbot-header-brand">
            <span class="chatbot-avatar" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
              </svg>
            </span>
            <div>
              <h2 class="chatbot-title" id="ecosort-chat-title">EcoSort Assistant</h2>
              <p class="chatbot-subtitle">AI Recycling &amp; Disposal Guide</p>
            </div>
          </div>

          <div class="chatbot-header-actions">
            <button type="button" class="chatbot-icon-btn" id="ecosort-chat-clear" title="Clear conversation" aria-label="Clear chat">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
              </svg>
            </button>
            <button type="button" class="chatbot-icon-btn" id="ecosort-chat-close" title="Close assistant" aria-label="Close chat">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </header>

        <div class="chatbot-messages" id="ecosort-chat-messages" aria-live="polite"></div>

        <div class="chatbot-suggestions" id="ecosort-chat-suggestions" aria-label="Suggested recycling questions">
          <span class="chatbot-suggestions-label">Suggested questions</span>
          <div class="chatbot-suggestion-chips" id="ecosort-suggestion-chips"></div>
        </div>

        <form class="chatbot-input-bar" id="ecosort-chat-form" novalidate>
          <input
            type="text"
            id="ecosort-chat-input"
            class="chatbot-input"
            placeholder="Ask about recycling or disposal..."
            maxlength="1500"
            autocomplete="off"
          />
          <button type="submit" class="btn btn-primary chatbot-send-btn" id="ecosort-chat-send" disabled>
            <span>Send</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        </form>
      </section>
    `;
        return wrapper;
    }

    document.addEventListener('DOMContentLoaded', () => {
        const root = createWidgetMarkup();
        document.body.appendChild(root);

        const toggleBtn = document.getElementById('ecosort-chat-toggle');
        const panel = document.getElementById('ecosort-chat-panel');
        const closeBtn = document.getElementById('ecosort-chat-close');
        const clearBtn = document.getElementById('ecosort-chat-clear');
        const messagesEl = document.getElementById('ecosort-chat-messages');
        const suggestionsWrap = document.getElementById('ecosort-chat-suggestions');
        const chipsContainer = document.getElementById('ecosort-suggestion-chips');
        const form = document.getElementById('ecosort-chat-form');
        const input = document.getElementById('ecosort-chat-input');
        const sendBtn = document.getElementById('ecosort-chat-send');

        let conversation = loadConversation();
        let isSending = false;

        function scrollToBottom() {
            messagesEl.scrollTop = messagesEl.scrollHeight;
        }

        function updateSendButtonState() {
            sendBtn.disabled = isSending || input.value.trim().length === 0;
        }

        function appendBubble(role, text, isError = false) {
            const bubble = document.createElement('div');
            bubble.className = `chat-bubble chat-bubble-${role}${isError ? ' chat-bubble-error' : ''}`;
            renderMessageContent(bubble, text);
            messagesEl.appendChild(bubble);
            scrollToBottom();
            return bubble;
        }

        function appendTypingIndicator() {
            const typing = document.createElement('div');
            typing.className = 'chat-bubble chat-bubble-assistant chat-typing';
            typing.setAttribute('aria-label', 'EcoSort Assistant is typing');
            typing.innerHTML = '<span></span><span></span><span></span>';
            messagesEl.appendChild(typing);
            scrollToBottom();
            return typing;
        }

        function renderAllMessages() {
            messagesEl.innerHTML = '';
            appendBubble('assistant', WELCOME_MESSAGE);
            conversation.forEach((msg) => {
                appendBubble(msg.role, msg.text, Boolean(msg.isError));
            });
            suggestionsWrap.hidden = conversation.length > 0;
        }

        function openChat() {
            panel.hidden = false;
            toggleBtn.setAttribute('aria-expanded', 'true');
            toggleBtn.classList.add('is-open');
            scrollToBottom();
            input.focus();
        }

        function closeChat() {
            panel.hidden = true;
            toggleBtn.setAttribute('aria-expanded', 'false');
            toggleBtn.classList.remove('is-open');
        }

        async function sendQuestion(rawText) {
            const text = rawText.trim();
            if (!text || isSending) return;

            isSending = true;
            input.value = '';
            updateSendButtonState();
            suggestionsWrap.hidden = true;

            const userTurn = { role: 'user', text };
            const historyForApi = conversation.filter((m) => !m.isError).slice(-10);
            conversation.push(userTurn);
            saveConversation(conversation);
            appendBubble('user', text);

            const typingEl = appendTypingIndicator();

            try {
                if (window.location.protocol === 'file:') {
                    throw new Error(
                        'Run the EcoSort AI server (`npm start`) and open http://localhost:3000 to chat with Gemini AI.'
                    );
                }

                const response = await fetch('/api/chat', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        message: text,
                        history: historyForApi
                    })
                });

                const payload = await response.json().catch(() => ({}));
                typingEl.remove();

                if (!response.ok || !payload?.ok) {
                    if (response.status === 404 && !payload?.error) {
                        throw new Error(
                            'API endpoint /api/chat not found (HTTP 404). Locally, run `npm start` and open http://localhost:3000. On Vercel, set Framework Preset to "Other" in Project Settings and redeploy.'
                        );
                    }
                    throw new Error(payload?.error || `Chat request failed (HTTP ${response.status}).`);
                }

                const assistantTurn = { role: 'assistant', text: payload.reply };
                conversation.push(assistantTurn);
                saveConversation(conversation);
                appendBubble('assistant', payload.reply);
            } catch (err) {
                typingEl.remove();
                const message =
                    err instanceof TypeError
                        ? 'Unable to reach the EcoSort AI backend. Make sure `node server.js` is running.'
                        : err.message || 'Sorry, I could not answer right now.';
                conversation.push({ role: 'assistant', text: message, isError: true });
                saveConversation(conversation);
                appendBubble('assistant', message, true);
            } finally {
                isSending = false;
                updateSendButtonState();
                input.focus();
            }
        }

        // Populate suggested questions
        SUGGESTED_QUESTIONS.forEach((question) => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'chatbot-chip';
            chip.textContent = question;
            chip.addEventListener('click', () => {
                if (panel.hidden) openChat();
                sendQuestion(question);
            });
            chipsContainer.appendChild(chip);
        });

        toggleBtn.addEventListener('click', () => {
            if (panel.hidden) openChat();
            else closeChat();
        });

        closeBtn.addEventListener('click', closeChat);

        clearBtn.addEventListener('click', () => {
            if (isSending) return;
            conversation = [];
            saveConversation(conversation);
            renderAllMessages();
        });

        input.addEventListener('input', updateSendButtonState);

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            sendQuestion(input.value);
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !panel.hidden) {
                closeChat();
                toggleBtn.focus();
            }
        });

        renderAllMessages();
        updateSendButtonState();
    });
})();

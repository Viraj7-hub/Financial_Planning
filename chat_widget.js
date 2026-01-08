// Chat Widget Logic

class MoneySaverChat {
    constructor() {
        this.isOpen = false;
        this.isTyping = false;
        this.init();
    }

    init() {
        this.injectStyles();
        this.createDOM();
        this.attachEventListeners();
    }

    injectStyles() {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'chat_widget.css';
        document.head.appendChild(link);
    }

    createDOM() {
        // Create FAB
        this.fab = document.createElement('button');
        this.fab.className = 'chat-fab';
        this.fab.innerHTML = `
            <svg viewBox="0 0 24 24">
                <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/>
            </svg>
        `;

        // Create Chat Window
        this.window = document.createElement('div');
        this.window.className = 'chat-window';
        this.window.innerHTML = `
            <div class="chat-header">
                <div class="chat-title">
                    <h3>Money Saver AI</h3>
                    <p>Ask me about your spending!</p>
                </div>
                <button class="chat-close">✕</button>
            </div>
            <div class="chat-messages">
                <div class="message bot">
                    Hi there! I can help you analyze your spending and find ways to save. Try asking "How much did I spend on food?" or "How can I save money?"
                </div>
            </div>
            <div class="chat-input-area">
                <input type="text" class="chat-input" placeholder="Type a message..." />
                <button class="chat-send">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="white">
                        <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>
                    </svg>
                </button>
            </div>
        `;

        document.body.appendChild(this.fab);
        document.body.appendChild(this.window);

        this.messagesContainer = this.window.querySelector('.chat-messages');
        this.input = this.window.querySelector('.chat-input');
        this.sendBtn = this.window.querySelector('.chat-send');
        this.closeBtn = this.window.querySelector('.chat-close');
    }

    attachEventListeners() {
        this.fab.addEventListener('click', () => this.toggleChat());
        this.closeBtn.addEventListener('click', () => this.toggleChat());

        this.sendBtn.addEventListener('click', () => this.sendMessage());
        this.input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.sendMessage();
        });
    }

    toggleChat() {
        this.isOpen = !this.isOpen;
        this.window.classList.toggle('open', this.isOpen);
        if (this.isOpen) {
            this.input.focus();
        }
    }

    async sendMessage() {
        const text = this.input.value.trim();
        if (!text || this.isTyping) return;

        // Add user message
        this.addMessage(text, 'user');
        this.input.value = '';

        // Show typing indicator
        this.showTyping();

        try {
            const response = await fetch('/api/chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ message: text })
            });

            const data = await response.json();

            this.hideTyping();
            this.addMessage(data.response || "Sorry, I couldn't process that.", 'bot');

        } catch (error) {
            console.error('Chat error:', error);
            this.hideTyping();
            this.addMessage("Sorry, something went wrong. Please try again.", 'bot');
        }
    }

    addMessage(text, sender) {
        const div = document.createElement('div');
        div.className = `message ${sender}`;

        // Convert markdown-style bold to HTML bold
        const formattedText = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        div.innerHTML = formattedText;

        this.messagesContainer.appendChild(div);
        this.scrollToBottom();
    }

    showTyping() {
        this.isTyping = true;
        const div = document.createElement('div');
        div.className = 'typing-indicator';
        div.innerHTML = `
            <div class="typing-dot"></div>
            <div class="typing-dot"></div>
            <div class="typing-dot"></div>
        `;
        this.messagesContainer.appendChild(div);
        this.scrollToBottom();
        this.typingElement = div;
    }

    hideTyping() {
        this.isTyping = false;
        if (this.typingElement) {
            this.typingElement.remove();
            this.typingElement = null;
        }
    }

    scrollToBottom() {
        this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
    }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    new MoneySaverChat();
});

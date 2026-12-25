import React, { useState, useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Bot, X, Send, Sparkles, Loader2, Compass, RotateCcw } from 'lucide-react';
import { api } from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import SafeMessageRenderer from '../ui/SafeMessageRenderer';

const INITIAL_ASSISTANT_MESSAGE = {
  role: 'model',
  text: "👋 Hi! I'm your **Alumnex Connect AI Career Mentor & Platform Navigator**.\n\nAsk me about [Resume ATS Reviews](/resume), [Alumni Mentors](/mentorship), [DevPulse Analytics](/devpulse), [Job Openings](/jobs), or any technical/career question!"
};

const QUICK_PROMPTS = [
  { label: '📄 Resume ATS Check', query: 'How can I optimize my resume for ATS on Alumnex Connect?' },
  { label: '🤝 Find a Mentor', query: 'How do I connect with an alumni mentor on Alumnex Connect?' },
  { label: '💼 Browse Jobs', query: 'Where can I find verified job and internship openings?' },
  { label: '⚡ DevPulse Stats', query: 'What is DevPulse and how does it track my coding stats?' },
  { label: '🗺️ Explore Site Map', query: 'Show me all available pages and services on Alumnex Connect' },
];

const FloatingAIAssistant = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState([INITIAL_ASSISTANT_MESSAGE]);
  const [lastMeta, setLastMeta] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);
  const { user } = useAuth();
  const location = useLocation();

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      const handleKeyDown = (e) => {
        if (e.key === 'Escape') setIsOpen(false);
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [history, isOpen]);

  const handleResetConversation = () => {
    setHistory([INITIAL_ASSISTANT_MESSAGE]);
    setLastMeta(null);
    setMessage('');
  };

  const sendQuery = async (queryText) => {
    if (!queryText.trim() || isLoading) return;

    const userMessage = queryText.trim();
    setMessage('');

    const updatedHistory = [...history, { role: 'user', text: userMessage }];
    setHistory(updatedHistory);
    setIsLoading(true);

    try {
      const response = await api.post('/ai/chat', {
        message: userMessage,
        history: history.slice(1) // send previous history excluding intro
      });

      if (response.data?.meta) {
        setLastMeta(response.data.meta);
      }
      setHistory([...updatedHistory, { role: 'model', text: response.data.reply, meta: response.data?.meta || null }]);
    } catch (error) {
      console.error('AI Chat error:', error);
      const errorMessage = error.response?.data?.message || "Sorry, I'm having trouble connecting right now. Please try again later.";
      setHistory([...updatedHistory, {
        role: 'model',
        text: errorMessage,
        isError: true
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendQuery(message);
  };

  if (!user) return null; // Don't show if not logged in
  if (location.pathname.startsWith('/chat')) return null; // Hide on chat page

  return (
    <>
      {/* Floating Button */}
      <AnimatePresence>
        {!isOpen && (
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setIsOpen(true)}
            aria-label="Open Alumnex AI Assistant"
            className="fixed z-60 w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 shadow-2xl flex items-center justify-center text-white cursor-pointer group hover:shadow-indigo-500/50 transition-shadow focus:outline-none focus:ring-2 focus:ring-indigo-400 focus:ring-offset-2 dark:focus:ring-offset-slate-900 right-4 sm:right-6"
            style={{
              bottom: 'calc(var(--alumnex-mobile-nav-height, 5.25rem) + var(--alumnex-safe-bottom, 0px) + 0.75rem)'
            }}
          >
            <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 group-hover:rotate-12 transition-transform" />
          </motion.button>
        )}
      </AnimatePresence>

      {/* Chat Window */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            role="dialog"
            aria-label="Alumnex AI Mentor Chat"
            className="fixed z-60 w-[calc(100%-2rem)] sm:w-96 left-4 sm:left-auto right-4 sm:right-6 flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-700/50"
            style={{
              bottom: 'calc(var(--alumnex-mobile-nav-height, 5.25rem) + var(--alumnex-safe-bottom, 0px) + 0.75rem)',
              height: 'calc(100dvh - var(--alumnex-mobile-nav-height, 5.25rem) - var(--alumnex-safe-bottom, 0px) - 6rem)',
              maxHeight: '34rem'
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 bg-gradient-to-r from-indigo-500 to-purple-600 text-white flex-shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center backdrop-blur-sm flex-shrink-0">
                  <Bot className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm truncate">Alumnex AI Mentor</h3>
                  <p className="text-[11px] text-indigo-100 opacity-90 flex items-center gap-1 truncate">
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${lastMeta?.isFallback ? 'bg-amber-300' : 'bg-emerald-400 animate-pulse'}`} />
                    {lastMeta?.isFallback
                      ? 'Offline Guidance Mode'
                      : lastMeta?.provider
                        ? `Live • ${lastMeta.provider}`
                        : 'Online • AI Career Assistant'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {history.length > 1 && (
                  <button
                    type="button"
                    onClick={handleResetConversation}
                    aria-label="Start new conversation"
                    title="New conversation"
                    className="p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close AI Assistant"
                  className="p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scrollbar bg-slate-50 dark:bg-slate-900/50">
              {history.map((msg, index) => (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  key={index}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-indigo-600 text-white rounded-br-sm shadow-md'
                        : msg.isError
                        ? 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 rounded-bl-sm'
                        : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 shadow-sm border border-slate-100 dark:border-slate-700/50 rounded-bl-sm prose prose-sm dark:prose-invert max-w-full'
                    }`}
                  >
                    {msg.role === 'model' ? (
                      <SafeMessageRenderer content={msg.text} />
                    ) : (
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    )}
                  </div>
                </motion.div>
              ))}

              {/* Quick Prompt Suggestion Chips (Shown initially) */}
              {history.length === 1 && !isLoading && (
                <div className="pt-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-400 dark:text-slate-500 mb-2">
                    <Compass className="w-3.5 h-3.5" />
                    <span>Quick Navigation & Advice</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_PROMPTS.map((prompt, i) => (
                      <button
                        key={i}
                        onClick={() => sendQuery(prompt.query)}
                        className="text-xs bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-full px-3 py-1.5 transition-all text-left shadow-2xs hover:border-indigo-300 dark:hover:border-indigo-500"
                      >
                        {prompt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {isLoading && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex justify-start"
                >
                  <div className="bg-white dark:bg-slate-800 rounded-2xl rounded-bl-sm px-4 py-3 shadow-sm border border-slate-100 dark:border-slate-700/50 flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 text-indigo-500 animate-spin" />
                    <span>Consulting Alumnex AI...</span>
                  </div>
                </motion.div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800">
              <form onSubmit={handleSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Ask for advice or any website page..."
                  className="flex-1 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-full px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 placeholder-slate-500"
                  disabled={isLoading}
                />
                <button
                  type="submit"
                  disabled={!message.trim() || isLoading}
                  className="w-10 h-10 flex-shrink-0 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 rounded-full flex items-center justify-center text-white transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4 ml-0.5" />
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default FloatingAIAssistant;

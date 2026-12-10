import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Ban, ShieldOff, X } from 'lucide-react';
import UserAvatar from './UserAvatar';

const BlockUserModal = ({
  isOpen,
  targetUser,
  isLoading = false,
  onClose,
  onConfirm,
}) => {
  return (
    <AnimatePresence>
      {isOpen && targetUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden"
          >
            <div className="p-6 text-center">
              <div className="flex justify-end -mt-2 -mr-2">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close modal"
                  className="p-1.5 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative mx-auto w-16 h-16 mb-4">
                <UserAvatar src={targetUser.photo} name={targetUser.name} className="w-16 h-16" />
                <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center ring-2 ring-white dark:ring-gray-900 shadow">
                  <Ban className="w-4 h-4" />
                </span>
              </div>

              <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">
                Block {targetUser.name}?
              </h3>

              <ul className="text-xs text-gray-500 dark:text-gray-400 space-y-2 text-left bg-gray-50 dark:bg-gray-800/60 rounded-2xl p-3.5 mb-5 border border-gray-100 dark:border-gray-800">
                <li className="flex items-start gap-2">
                  <ShieldOff className="w-3.5 h-3.5 text-red-500 flex-shrink-0 mt-0.5" />
                  <span>They won&apos;t be able to find your profile, posts, or message/call you.</span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldOff className="w-3.5 h-3.5 text-red-500 flex-shrink-0 mt-0.5" />
                  <span>You will automatically unfollow each other and remove any connections.</span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldOff className="w-3.5 h-3.5 text-red-500 flex-shrink-0 mt-0.5" />
                  <span>They won&apos;t be notified that you blocked them.</span>
                </li>
              </ul>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={onConfirm}
                  disabled={isLoading}
                  className="w-full py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-sm transition-colors disabled:opacity-50 shadow-sm"
                >
                  {isLoading ? 'Blocking...' : 'Block'}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isLoading}
                  className="w-full py-2.5 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 font-semibold text-sm transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default BlockUserModal;

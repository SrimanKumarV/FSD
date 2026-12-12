import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, Mail, Phone, MapPin, Send, CheckCircle } from 'lucide-react';
import api from '../../utils/api';
import notify from '../../utils/notify';
import { FormError } from '../../components/ui/FormField';

const ContactUs = () => {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', subject: '', message: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm(f => ({ ...f, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    const nextErrors = {};
    if (!form.firstName.trim()) nextErrors.firstName = 'First name is required.';
    if (!form.email.trim()) {
      nextErrors.email = 'Email address is required.';
    } else if (!/\S+@\S+\.\S+/.test(form.email.trim())) {
      nextErrors.email = 'Please enter a valid email address.';
    }
    if (!form.message.trim()) nextErrors.message = 'Please enter your message.';

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setLoading(true);
    try {
      await api.post('/helpdesk', {
        name: `${form.firstName} ${form.lastName}`.trim(),
        email: form.email.trim(),
        subject: form.subject.trim() || 'Contact Form Enquiry',
        message: form.message.trim(),
      });
      setSent(true);
      notify.success("Message sent. We'll get back to you shortly.");
    } catch (err) {
      notify.fromError(err, 'Failed to send message. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 transition-colors duration-300 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <Link to="/" className="inline-flex items-center text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 font-medium mb-8 transition-colors">
          <ArrowLeft className="w-5 h-5 mr-2" />
          Back to Home
        </Link>
        
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
          {/* Contact Information */}
          <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5 }}>
            <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-6">Get in Touch</h1>
            <p className="text-lg text-gray-600 dark:text-gray-400 mb-12">
              We'd love to hear from you. Fill out this form and our team will respond within 24 hours.
            </p>

            <div className="space-y-8">
              <div className="flex items-start gap-4">
                <div className="p-4 bg-primary-100 dark:bg-primary-900/30 rounded-2xl">
                  <Mail className="w-6 h-6 text-primary-600 dark:text-primary-400" />
                </div>
                <div>
                  <h3 className="text-xl font-semibold text-gray-900 dark:text-white">Email</h3>
                  <p className="text-gray-600 dark:text-gray-400 mt-1">Our friendly team is here to help.</p>
                  <a href="mailto:support@alumnexconnect.com" className="text-primary-600 dark:text-primary-400 font-medium mt-2 inline-block">
                    support@alumnexconnect.com
                  </a>
                </div>
              </div>

              <div className="flex items-start gap-4">
                <div className="p-4 bg-primary-100 dark:bg-primary-900/30 rounded-2xl">
                  <Phone className="w-6 h-6 text-primary-600 dark:text-primary-400" />
                </div>
                <div>
                  <h3 className="text-xl font-semibold text-gray-900 dark:text-white">Phone</h3>
                  <p className="text-gray-600 dark:text-gray-400 mt-1">Mon-Fri from 9am to 6pm IST.</p>
                  <p className="text-primary-600 dark:text-primary-400 font-medium mt-2">+91 99999 00000</p>
                </div>
              </div>

              <div className="flex items-start gap-4">
                <div className="p-4 bg-primary-100 dark:bg-primary-900/30 rounded-2xl">
                  <MapPin className="w-6 h-6 text-primary-600 dark:text-primary-400" />
                </div>
                <div>
                  <h3 className="text-xl font-semibold text-gray-900 dark:text-white">Office</h3>
                  <p className="text-gray-600 dark:text-gray-400 mt-1">Come say hello at our office.</p>
                  <p className="text-primary-600 dark:text-primary-400 font-medium mt-2">
                    Alumnex Connect HQ<br />Hyderabad, Telangana, India
                  </p>
                </div>
              </div>
            </div>
          </motion.div>

          {/* Contact Form */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="glass-card bg-white/80 dark:bg-gray-800/80 rounded-3xl p-8 shadow-xl"
          >
            {sent ? (
              <div className="flex flex-col items-center justify-center h-full py-12 text-center">
                <div className="w-16 h-16 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center mb-4">
                  <CheckCircle className="w-8 h-8 text-green-600 dark:text-green-400" />
                </div>
                <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Message Sent!</h3>
                <p className="text-gray-600 dark:text-gray-400">We'll get back to you at <strong>{form.email}</strong> within 24 hours.</p>
                <button
                  onClick={() => { setSent(false); setForm({ firstName: '', lastName: '', email: '', subject: '', message: '' }); }}
                  className="mt-6 text-primary-600 dark:text-primary-400 font-medium hover:underline"
                >Send another message</button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div>
                    <label htmlFor="firstName" className="block text-sm font-medium text-gray-700 dark:text-gray-300">First name <span className="text-red-500">*</span></label>
                    <input type="text" id="firstName" name="firstName" required aria-invalid={fieldErrors.firstName ? 'true' : 'false'} value={form.firstName} onChange={handleChange}
                      className={`mt-2 glass-input block w-full px-4 py-3 rounded-xl focus:outline-none transition-all ${fieldErrors.firstName ? 'border-red-500 ring-1 ring-red-500' : ''}`} placeholder="First name" />
                    <FormError error={fieldErrors.firstName} />
                  </div>
                  <div>
                    <label htmlFor="lastName" className="block text-sm font-medium text-gray-700 dark:text-gray-300">Last name</label>
                    <input type="text" id="lastName" name="lastName" value={form.lastName} onChange={handleChange}
                      className="mt-2 glass-input block w-full px-4 py-3 rounded-xl focus:outline-none transition-all" placeholder="Last name" />
                  </div>
                </div>

                <div>
                  <label htmlFor="email" className="block text-sm font-medium text-gray-700 dark:text-gray-300">Email <span className="text-red-500">*</span></label>
                  <input type="email" id="email" name="email" required aria-invalid={fieldErrors.email ? 'true' : 'false'} value={form.email} onChange={handleChange}
                    className={`mt-2 glass-input block w-full px-4 py-3 rounded-xl focus:outline-none transition-all ${fieldErrors.email ? 'border-red-500 ring-1 ring-red-500' : ''}`} placeholder="you@example.com" />
                  <FormError error={fieldErrors.email} />
                </div>

                <div>
                  <label htmlFor="subject" className="block text-sm font-medium text-gray-700 dark:text-gray-300">Subject</label>
                  <input type="text" id="subject" name="subject" value={form.subject} onChange={handleChange}
                    className="mt-2 glass-input block w-full px-4 py-3 rounded-xl focus:outline-none transition-all" placeholder="How can we help?" />
                </div>

                <div>
                  <label htmlFor="message" className="block text-sm font-medium text-gray-700 dark:text-gray-300">Message <span className="text-red-500">*</span></label>
                  <textarea id="message" name="message" rows="4" required aria-invalid={fieldErrors.message ? 'true' : 'false'} value={form.message} onChange={handleChange}
                    className={`mt-2 glass-input block w-full px-4 py-3 rounded-xl focus:outline-none transition-all resize-none ${fieldErrors.message ? 'border-red-500 ring-1 ring-red-500' : ''}`}
                    placeholder="Leave us a message..." />
                  <FormError error={fieldErrors.message} />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex justify-center items-center py-3.5 px-4 rounded-xl text-sm font-bold text-white shadow-lg transition-all duration-300 bg-primary-600 hover:bg-primary-700 disabled:opacity-60"
                >
                  <Send className="w-5 h-5 mr-2" />
                  {loading ? 'Sending...' : 'Send message'}
                </button>
              </form>
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
};

export default ContactUs;

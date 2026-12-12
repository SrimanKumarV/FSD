import React, { useState, useEffect } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Briefcase, MapPin, Building, Clock, ExternalLink, Trash2, User as UserIcon } from 'lucide-react';
import api from '../../utils/api';
import { getSafeExternalUrl } from '../../utils/safeUrl';
import notify from '../../utils/notify';
import { useAuth } from '../../contexts/AuthContext';
import { useConfirm } from '../../contexts/ConfirmContext';
import PostJobModal from '../../components/opportunities/PostJobModal';
import UserAvatar from '../../components/UserAvatar';

const CareerBoard = () => {
  const { user } = useAuth();
  const confirm = useConfirm();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState('jobs');
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPostModal, setShowPostModal] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    fetchJobs();
    const queryParams = new URLSearchParams(location.search);
    if (queryParams.get('action') === 'post') {
      setShowPostModal(true);
    }
  }, [location.search]);

  const fetchJobs = async () => {
    try {
      setLoading(true);
      const res = await api.get('/jobs', { params: { limit: 50 } });
      setJobs(res.data.jobs || []);
    } catch (error) {
      notify.fromError(error, 'Failed to load opportunities.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteJob = async (jobId) => {
    const ok = await confirm({
      title: 'Delete Opportunity',
      description: 'Are you sure you want to delete this posted opportunity? This cannot be undone.',
      confirmLabel: 'Delete Opportunity',
      variant: 'danger',
    });
    if (!ok) return;
    setDeletingId(jobId);
    try {
      await api.delete(`/jobs/${jobId}`);
      notify.success('Opportunity deleted successfully.');
      setJobs(prev => prev.filter(j => String(j._id || j.id) !== String(jobId)));
    } catch (error) {
      notify.fromError(error, 'Failed to delete opportunity.');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredJobs = jobs.filter(job => {
    if (activeTab === 'jobs') return job.jobType === 'full-time' || job.jobType === 'part-time' || job.jobType === 'contract' || job.jobType === 'freelance';
    if (activeTab === 'internships') return job.jobType === 'internship';
    if (activeTab === 'referrals') return job.jobType === 'referral';
    return true; // fallback
  });

  const currentUserId = user?._id || user?.id;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Career Opportunities</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">Find internships, jobs, referrals, and walk-in drives posted by alumni.</p>
        </div>
        {(user?.role === 'alumni' || user?.role === 'admin') && (
          <button 
            onClick={() => setShowPostModal(true)}
            className="bg-primary-600 text-white px-4 py-2 rounded-lg font-medium shadow hover:bg-primary-700 transition-colors"
          >
            Post Opportunity
          </button>
        )}
      </div>

      <div className="flex space-x-4 border-b border-gray-200 dark:border-gray-800 mb-6">
        {['jobs', 'internships', 'referrals'].map(tab => (
          <button 
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`pb-4 px-2 font-medium capitalize transition-colors ${
              activeTab === tab 
                ? 'border-b-2 border-primary-600 text-primary-600 dark:text-primary-400 dark:border-primary-400' 
                : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500 dark:text-gray-400">Loading opportunities...</div>
      ) : (
        <div className="grid gap-6">
          {filteredJobs.length === 0 ? (
            <div className="text-center py-12 text-gray-500 dark:text-gray-400">No {activeTab} available at the moment.</div>
          ) : (
            filteredJobs.map(job => {
              const jobId = job._id || job.id;
              const poster = typeof job.postedBy === 'object' && job.postedBy !== null ? job.postedBy : null;
              const posterId = poster?._id || (typeof job.postedBy === 'string' ? job.postedBy : null);
              const isOwner = Boolean(currentUserId && posterId && String(posterId) === String(currentUserId));
              const posterRoleLabel = poster?.role ? poster.role.charAt(0).toUpperCase() + poster.role.slice(1) : 'Alumni';
              const posterTitle = [poster?.alumniInfo?.position, poster?.alumniInfo?.company].filter(Boolean).join(' at ');

              return (
              <div key={jobId} className="bg-white dark:bg-gray-800 p-6 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm hover:shadow-md transition">
                <div className="flex justify-between items-start flex-col sm:flex-row gap-4">
                  <div className="flex items-start space-x-4 min-w-0 flex-1">
                    <div className="w-12 h-12 bg-gray-100 dark:bg-gray-700 rounded-lg flex items-center justify-center shrink-0">
                      {job.companyLogo ? (
                        <img src={job.companyLogo} alt={job.company} className="w-10 h-10 object-contain rounded" />
                      ) : (
                        <Building className="w-6 h-6 text-gray-500 dark:text-gray-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-xl font-bold text-gray-900 dark:text-white">{job.title}</h3>
                        {isOwner && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            Posted by you
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 mt-2 text-sm text-gray-600 dark:text-gray-300">
                        <span className="flex items-center"><Building className="w-4 h-4 mr-1 text-gray-500"/> {job.company}</span>
                        <span className="flex items-center"><MapPin className="w-4 h-4 mr-1 text-gray-500"/> {job.location} {job.isRemote && '(Remote)'}</span>
                        <span className="flex items-center"><Briefcase className="w-4 h-4 mr-1 text-gray-500"/> <span className="capitalize">{job.jobType}</span></span>
                        <span className="flex items-center"><Clock className="w-4 h-4 mr-1 text-gray-500"/> {new Date(job.createdAt).toLocaleDateString()}</span>
                      </div>
                      {job.description && (
                        <p className="text-sm text-gray-600 dark:text-gray-300 mt-3 line-clamp-2">
                          {job.description}
                        </p>
                      )}
                      {job.skills && job.skills.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-3">
                          {job.skills.map((skill, idx) => (
                            <span key={idx} className="bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs px-2 py-1 rounded">
                              {skill}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Posted By attribution */}
                      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-700/70 flex items-center gap-2.5 flex-wrap">
                        {poster ? (
                          <Link
                            to={`/users/${posterId}`}
                            className="inline-flex items-center gap-2 group hover:opacity-90 transition-opacity"
                          >
                            <UserAvatar src={poster.photo} name={poster.name} className="w-6 h-6 flex-shrink-0" />
                            <span className="text-xs text-gray-500 dark:text-gray-400">
                              Posted by{' '}
                              <span className="font-semibold text-gray-800 dark:text-gray-200 group-hover:text-primary-600 dark:group-hover:text-primary-400">
                                {poster.name}
                              </span>
                            </span>
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                              {posterRoleLabel}
                            </span>
                            {posterTitle && (
                              <span className="text-xs text-gray-500 dark:text-gray-400 hidden sm:inline">
                                • {posterTitle}
                              </span>
                            )}
                          </Link>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                            <UserIcon className="w-3.5 h-3.5" />
                            Posted by Alumni Member
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => handleDeleteJob(jobId)}
                        disabled={deletingId === jobId}
                        aria-label={`Delete ${job.title}`}
                        title="Delete posted opportunity"
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg font-medium text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/60 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>{deletingId === jobId ? 'Deleting...' : 'Delete'}</span>
                      </button>
                    )}
                    {getSafeExternalUrl(job.applicationLink) ? (
                      <a href={getSafeExternalUrl(job.applicationLink)} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto text-center bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 px-6 py-2 rounded-lg font-medium hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors flex items-center justify-center gap-2">
                        Apply External <ExternalLink className="w-4 h-4" />
                      </a>
                    ) : job.contactEmail ? (
                      <a href={`mailto:${job.contactEmail}?subject=${encodeURIComponent(`Application for ${job.title}`)}`} className="w-full sm:w-auto text-center bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 px-6 py-2 rounded-lg font-medium hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                        Apply Now
                      </a>
                    ) : posterId ? (
                      <Link to={`/users/${posterId}`} className="w-full sm:w-auto text-center bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 px-6 py-2 rounded-lg font-medium hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                        Contact Poster
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => notify.info('Direct application link was not provided for this listing.')}
                        className="w-full sm:w-auto text-center bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 px-6 py-2 rounded-lg font-medium transition-colors"
                      >
                        Listing Info Only
                      </button>
                    )}
                  </div>
                </div>
              </div>
              );
            })
          )}
        </div>
      )}
      
      {showPostModal && (
        <PostJobModal 
          onClose={() => setShowPostModal(false)}
          onSuccess={() => {
            setShowPostModal(false);
            fetchJobs();
          }}
        />
      )}
    </div>
  );
};

export default CareerBoard;

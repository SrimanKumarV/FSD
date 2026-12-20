import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { motion } from 'framer-motion';
import { 
  Mail, 
  MapPin, 
  Briefcase, 
  Edit3,
  X,
  Camera,
  Linkedin,
  Github,
  Globe,
  Twitter,
  MessageSquare,
  Users,
  FileText,
  FolderGit2,
  ExternalLink,
  Code,
  Building2,
  UserMinus,
  Ban
} from 'lucide-react';
import toast from 'react-hot-toast';
import notify from '../utils/notify';
import { api } from '../utils/api';
import { getSafeExternalUrl } from '../utils/safeUrl';
import UserAvatar from '../components/UserAvatar';
import BlockUserModal from '../components/BlockUserModal';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import DefaultAvatar from '../components/DefaultAvatar';

import { useProfile } from '../contexts/ProfileContext';

const Profile = () => {
  const { user } = useAuth();
  const { updateProfile: updateUser } = useProfile();
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    bio: '',
    location: '',
    country: '',
    college: '',
    skills: [],
    photo: '',
    socialLinks: {
      linkedin: '',
      github: '',
      twitter: '',
      website: '',
      portfolio: ''
    },
    establishedYear: '',
    accreditation: '',
    officialUrl: ''
  });

  const [newSkill, setNewSkill] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [activeTab, setActiveTab] = useState('about');
  const [network, setNetwork] = useState({ followers: [], following: [] });
  const [networkLoading, setNetworkLoading] = useState(true);
  const [userToBlock, setUserToBlock] = useState(null);
  const [blockingUser, setBlockingUser] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef(null);

  const handleFileSelect = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const uploadData = new FormData();
    uploadData.append('file', file);

    try {
      setUploadingPhoto(true);
      const res = await api.post('/upload', uploadData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setFormData(prev => ({
        ...prev,
        photo: res.data.url
      }));
      notify.success('Profile photo uploaded. Save changes to apply.');
    } catch (error) {
      console.error('Upload failed', error);
      notify.fromError(error, 'Failed to upload photo. Please try a smaller image.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const fetchNetwork = async (userId) => {
    try {
      setNetworkLoading(true);
      const res = await api.get(`/users/${userId}/connections`);
      setNetwork({ followers: res.data.followers || [], following: res.data.following || [] });
    } catch (error) {
      console.error('Error fetching network:', error);
    } finally {
      setNetworkLoading(false);
    }
  };

  const handleUnfollowFromProfile = async (targetUser) => {
    try {
      await api.post(`/users/${targetUser._id}/unfollow`);
      setNetwork(prev => ({
        ...prev,
        following: prev.following.filter(u => u._id !== targetUser._id)
      }));
      queryClient.invalidateQueries(['user-connections']);
      queryClient.invalidateQueries(['network-users']);
      toast.success(`Unfollowed ${targetUser.name}`);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to unfollow user');
    }
  };

  const handleRemoveFollower = async (follower) => {
    try {
      await api.post(`/users/${follower._id}/remove-follower`);
      setNetwork(prev => ({
        ...prev,
        followers: prev.followers.filter(u => u._id !== follower._id)
      }));
      queryClient.invalidateQueries(['user-connections']);
      queryClient.invalidateQueries(['network-users']);
      toast.success(`Removed ${follower.name} from followers`);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to remove follower');
    }
  };

  const handleConfirmBlockFromProfile = async () => {
    if (!userToBlock) return;
    try {
      setBlockingUser(true);
      await api.post(`/users/${userToBlock._id}/block`);
      setNetwork(prev => ({
        followers: prev.followers.filter(u => u._id !== userToBlock._id),
        following: prev.following.filter(u => u._id !== userToBlock._id)
      }));
      queryClient.invalidateQueries(['user-connections']);
      queryClient.invalidateQueries(['network-users']);
      queryClient.invalidateQueries(['blocked-users']);
      queryClient.invalidateQueries(['user-chats']);
      toast.success(`Blocked ${userToBlock.name}`);
      setUserToBlock(null);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to block user');
    } finally {
      setBlockingUser(false);
    }
  };



  // Fetch user's forum posts
  const { data: userPostsData, isLoading: loadingPosts } = useQuery(
    ['user-posts', user?._id],
    () => api.get(`/forum`, { params: { author: user?._id } }),
    { enabled: !!user?._id && activeTab === 'posts' }
  );

  // Fetch user projects
  const { data: projectsData, isLoading: projectsLoading } = useQuery(
    ['user-projects', user?._id],
    () => api.get(`/projects/user/${user?._id}`).then(res => res.data),
    { enabled: !!user?._id && activeTab === 'projects' }
  );

  useEffect(() => {
    if (user) {
      setFormData({
        name: user.name || '',
        bio: user.bio || '',
        location: user.location || '',
        country: user.country || '',
        college: user.college || '',
        department: user.department || '',
        skills: user.skills || [],
        photo: user.photo || '',
        socialLinks: {
          linkedin: user.socialLinks?.linkedin || '',
          github: user.socialLinks?.github || '',
          twitter: user.socialLinks?.twitter || '',
          website: user.socialLinks?.website || '',
          portfolio: user.socialLinks?.portfolio || ''
        },
        establishedYear: user.collegeInfo?.establishedYear || '',
        accreditation: user.collegeInfo?.accreditation || '',
        officialUrl: user.collegeInfo?.officialUrl || ''
      });


      fetchNetwork(user._id);
    }
  }, [user]);

  useEffect(() => {
    if (isEditing && !formData.location) {
      fetch('https://ipapi.co/json/')
        .then(res => res.json())
        .then(data => {
          if (data.city && data.country_name) {
            setFormData(prev => ({ ...prev, location: `${data.city}, ${data.country_name}` }));
          }
        })
        .catch(err => console.error('Error fetching location:', err));
    }
  }, [isEditing, formData.location]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    if (name.includes('.')) {
      const [parent, child] = name.split('.');
      setFormData(prev => ({
        ...prev,
        [parent]: {
          ...prev[parent],
          [child]: value
        }
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value
      }));
    }
  };



  const addSkill = () => {
    if (newSkill.trim() && !formData.skills.includes(newSkill.trim())) {
      setFormData(prev => ({
        ...prev,
        skills: [...prev.skills, newSkill.trim()]
      }));
      setNewSkill('');
    }
  };

  const removeSkill = (skillToRemove) => {
    setFormData(prev => ({
      ...prev,
      skills: prev.skills.filter(skill => skill !== skillToRemove)
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading || uploadingPhoto) return;
    setLoading(true);
    try {
      const mainRes = await updateUser(formData);
      if (mainRes?.success === false) return;
      if (user.role === 'college') {
        const collegeRes = await updateUser({
          establishedYear: formData.establishedYear,
          accreditation: formData.accreditation,
          officialUrl: formData.officialUrl
        }, 'college');
        if (collegeRes?.success === false) return;
      }
      setIsEditing(false);
    } catch (error) {
      console.error('Error updating profile:', error);
    } finally {
      setLoading(false);
    }
  };



  const getStatusColor = (status) => {
    switch (status) {
      case 'available': return 'text-green-600 bg-green-100';
      case 'busy': return 'text-red-600 bg-red-100';
      case 'away': return 'text-yellow-600 bg-yellow-100';
      default: return 'text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-700';
    }
  };

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 py-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6 mb-8"
        >
          <div className="flex items-center justify-between mb-6">
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Profile</h1>
            <button
              onClick={() => setIsEditing(!isEditing)}
              className="flex items-center px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors"
            >
              {isEditing ? <X className="w-4 h-4 mr-2" /> : <Edit3 className="w-4 h-4 mr-2" />}
              {isEditing ? 'Cancel' : 'Edit Profile'}
            </button>
          </div>

          {/* Profile Header */}
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
            <div className="relative shrink-0">
              <div className="w-32 h-32 rounded-full bg-gray-200 dark:bg-gray-700 flex items-center justify-center overflow-hidden border-4 border-white dark:border-gray-800 shadow-lg">
                <UserAvatar src={isEditing ? formData.photo : user.photo} name={user.name} className="w-full h-full" />
              </div>
              {isEditing && (
                <>
                  <input type="file" ref={fileInputRef} onChange={handleFileSelect} className="hidden" accept="image/*" />
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="absolute bottom-0 right-0 bg-primary text-white p-2 rounded-full hover:bg-primary-dark transition-colors z-10">
                    <Camera className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>

            <div className="flex-1 text-center sm:text-left w-full min-w-0">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 mb-4">
                <h2 className="text-2xl font-semibold text-gray-900 dark:text-white break-words max-w-full">{user.name}</h2>
                <span className={`px-3 py-1 rounded-full text-sm font-medium shrink-0 ${getStatusColor(user.status)}`}>
                  {user.status || 'offline'}
                </span>
              </div>
              
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-6 gap-y-3 text-gray-600 dark:text-gray-400">
                <div className="flex items-center min-w-0">
                  <Mail className="w-4 h-4 mr-2 shrink-0" />
                  <span className="truncate">{user.email}</span>
                </div>
                <div className="flex items-center whitespace-nowrap shrink-0">
                  <Briefcase className="w-4 h-4 mr-2" />
                  <span className="capitalize">{user.role}</span>
                </div>
                {user.location && (
                  <div className="flex items-center">
                    <MapPin className="w-4 h-4 mr-2" />
                    {user.location}
                  </div>
                )}
                {user.country && (
                  <div className="flex items-center">
                    <Globe className="w-4 h-4 mr-2" />
                    {user.country}
                  </div>
                )}
                {user.college && (
                  <div className="flex items-center">
                    <Building2 className="w-4 h-4 mr-2" />
                    {user.college}
                  </div>
                )}
                {user.department && (
                  <div className="flex items-center">
                    <FileText className="w-4 h-4 mr-2" />
                    {user.department}
                  </div>
                )}
              </div>

              {user.bio && (
                <p className="text-gray-700 dark:text-gray-300 mt-4 leading-relaxed">{user.bio}</p>
              )}

              <div className="flex items-center space-x-6 mt-6 pt-6 border-t border-gray-100 dark:border-gray-700">
                <div className="text-center cursor-pointer hover:opacity-80" onClick={() => setActiveTab('network')}>
                  {networkLoading ? (
                    <div className="w-10 h-7 bg-slate-200 dark:bg-slate-700 animate-pulse mx-auto rounded mb-1"></div>
                  ) : (
                    <span className="block text-2xl font-bold text-gray-900 dark:text-white">{network.followers.length}</span>
                  )}
                  <span className="text-sm text-gray-500 dark:text-gray-400">Followers</span>
                </div>
                <div className="text-center cursor-pointer hover:opacity-80" onClick={() => setActiveTab('network')}>
                  {networkLoading ? (
                    <div className="w-10 h-7 bg-slate-200 dark:bg-slate-700 animate-pulse mx-auto rounded mb-1"></div>
                  ) : (
                    <span className="block text-2xl font-bold text-gray-900 dark:text-white">{network.following.length}</span>
                  )}
                  <span className="text-sm text-gray-500 dark:text-gray-400">Following</span>
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Tabs */}
        <div className="flex overflow-x-auto custom-scrollbar border-b border-gray-200 dark:border-gray-700 mb-8">
          <div className="flex min-w-max">
            <button
              onClick={() => setActiveTab('about')}
              className={`px-6 py-3 font-semibold text-sm transition-colors relative whitespace-nowrap ${activeTab === 'about' ? 'text-primary' : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'}`}
            >
              About
              {activeTab === 'about' && <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
            </button>
            <button
              onClick={() => setActiveTab('network')}
              className={`px-6 py-3 font-semibold text-sm transition-colors relative whitespace-nowrap ${activeTab === 'network' ? 'text-primary' : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'}`}
            >
              Network
              {activeTab === 'network' && <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
            </button>
            <button
              onClick={() => setActiveTab('posts')}
              className={`px-6 py-3 font-semibold text-sm transition-colors relative whitespace-nowrap ${activeTab === 'posts' ? 'text-primary' : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'}`}
            >
              Posts
              {activeTab === 'posts' && <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
            </button>
            <button
              onClick={() => setActiveTab('projects')}
              className={`px-6 py-3 font-semibold text-sm transition-colors relative whitespace-nowrap ${activeTab === 'projects' ? 'text-primary' : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'}`}
            >
              Projects
              {activeTab === 'projects' && <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
            </button>
          </div>
        </div>

        {/* Profile Form */}
        {isEditing && (
          <motion.form
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            onSubmit={handleSubmit}
            className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6 mb-8"
          >
            <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-6">Basic Information</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Full Name
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Profile Picture
                </label>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={loading}
                    className="px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors whitespace-nowrap font-medium text-sm disabled:opacity-50"
                  >
                    Upload Image
                  </button>
                  {formData.photo && <span className="text-sm text-green-600 dark:text-green-400 font-medium">Image successfully uploaded!</span>}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Location
                </label>
                <input
                  type="text"
                  name="location"
                  value={formData.location}
                  onChange={handleInputChange}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Country
                </label>
                <input
                  type="text"
                  name="country"
                  value={formData.country}
                  onChange={handleInputChange}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  College / University
                </label>
                <input
                  type="text"
                  name="college"
                  value={formData.college}
                  onChange={handleInputChange}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Department
                </label>
                <input
                  type="text"
                  name="department"
                  value={formData.department}
                  onChange={handleInputChange}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Bio
                </label>
                <textarea
                  name="bio"
                  value={formData.bio}
                  onChange={handleInputChange}
                  rows={4}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500"
                  placeholder="Tell us about yourself..."
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Skills
                </label>
                <div className="flex items-center space-x-2 mb-3">
                  <input
                    type="text"
                    value={newSkill}
                    onChange={(e) => setNewSkill(e.target.value)}
                    className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500"
                    placeholder="Add a skill..."
                    onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), addSkill())}
                  />
                  <button
                    type="button"
                    onClick={addSkill}
                    className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors"
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {formData.skills.map((skill, index) => (
                    <span
                      key={index}
                      className="inline-flex items-center px-3 py-1 rounded-full text-sm bg-primary text-white"
                    >
                      {skill}
                      <button
                        type="button"
                        onClick={() => removeSkill(skill)}
                        className="ml-2 hover:text-red-200"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              {user.role === 'college' && (
                <>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Established Year
                    </label>
                    <input
                      type="number"
                      name="establishedYear"
                      value={formData.establishedYear}
                      onChange={handleInputChange}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Accreditation
                    </label>
                    <input
                      type="text"
                      name="accreditation"
                      value={formData.accreditation}
                      onChange={handleInputChange}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Official URL
                    </label>
                    <input
                      type="url"
                      name="officialUrl"
                      value={formData.officialUrl}
                      onChange={handleInputChange}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="mt-8">
              <h4 className="text-lg font-medium text-gray-900 dark:text-white mb-4">Social Links</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <Linkedin className="w-4 h-4 inline mr-2" />
                    LinkedIn
                  </label>
                  <input
                    type="url"
                    name="socialLinks.linkedin"
                    value={formData.socialLinks.linkedin}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500"
                    placeholder="https://linkedin.com/in/username"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <Github className="w-4 h-4 inline mr-2" />
                    GitHub
                  </label>
                  <input
                    type="url"
                    name="socialLinks.github"
                    value={formData.socialLinks.github}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500"
                    placeholder="https://github.com/username"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <Twitter className="w-4 h-4 inline mr-2" />
                    Twitter
                  </label>
                  <input
                    type="url"
                    name="socialLinks.twitter"
                    value={formData.socialLinks.twitter}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500"
                    placeholder="https://twitter.com/username"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <Globe className="w-4 h-4 inline mr-2" />
                    Website
                  </label>
                  <input
                    type="url"
                    name="socialLinks.website"
                    value={formData.socialLinks.website}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500"
                    placeholder="https://yourwebsite.com"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <FileText className="w-4 h-4 inline mr-2" />
                    Portfolio
                  </label>
                  <input
                    type="url"
                    name="socialLinks.portfolio"
                    value={formData.socialLinks.portfolio}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500"
                    placeholder="https://yourportfolio.com"
                  />
                </div>
              </div>
            </div>

            <div className="mt-8 flex justify-end space-x-4">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-6 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:bg-gray-900 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="px-6 py-2 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors disabled:opacity-50"
              >
                {loading ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </motion.form>
        )}

        {/* About Tab */}
        {!isEditing && activeTab === 'about' && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6"
          >
            {user.skills?.length > 0 && (
              <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm p-6 border border-gray-100 dark:border-gray-700">
                <h3 className="text-sm font-bold text-gray-500 uppercase tracking-widest mb-4">Skills</h3>
                <div className="flex flex-wrap gap-2">
                  {user.skills.map(s => (
                    <span key={s} className="px-3 py-1 rounded-full text-sm bg-primary/10 text-primary border border-primary/20">{s}</span>
                  ))}
                </div>
              </div>
            )}
            
            {user.role === 'alumni' && (user.alumniInfo?.company || user.alumniInfo?.position) && (
              <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm p-6 border border-gray-100 dark:border-gray-700">
                <h3 className="text-sm font-bold text-gray-500 uppercase tracking-widest mb-4">Work</h3>
                <p className="text-gray-900 dark:text-white font-semibold text-lg">{user.alumniInfo?.position}</p>
                <p className="text-gray-500 dark:text-gray-400">{user.alumniInfo?.company} {user.alumniInfo?.industry && `· ${user.alumniInfo?.industry}`}</p>
              </div>
            )}
            
            {user.socialLinks && Object.values(user.socialLinks).some(Boolean) && (
              <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm p-6 border border-gray-100 dark:border-gray-700">
                <h3 className="text-sm font-bold text-gray-500 uppercase tracking-widest mb-4">Links</h3>
                <div className="flex flex-wrap gap-4">
                  {getSafeExternalUrl(user.socialLinks.github) && <a href={getSafeExternalUrl(user.socialLinks.github)} target="_blank" rel="noopener noreferrer" className="text-gray-600 dark:text-gray-400 hover:text-primary dark:hover:text-primary transition-colors flex items-center gap-2"><Github className="w-5 h-5"/> GitHub</a>}
                  {getSafeExternalUrl(user.socialLinks.linkedin) && <a href={getSafeExternalUrl(user.socialLinks.linkedin)} target="_blank" rel="noopener noreferrer" className="text-gray-600 dark:text-gray-400 hover:text-primary dark:hover:text-primary transition-colors flex items-center gap-2"><Linkedin className="w-5 h-5"/> LinkedIn</a>}
                  {getSafeExternalUrl(user.socialLinks.twitter) && <a href={getSafeExternalUrl(user.socialLinks.twitter)} target="_blank" rel="noopener noreferrer" className="text-gray-600 dark:text-gray-400 hover:text-primary dark:hover:text-primary transition-colors flex items-center gap-2"><Twitter className="w-5 h-5"/> Twitter</a>}
                  {getSafeExternalUrl(user.socialLinks.website) && <a href={getSafeExternalUrl(user.socialLinks.website)} target="_blank" rel="noopener noreferrer" className="text-gray-600 dark:text-gray-400 hover:text-primary dark:hover:text-primary transition-colors flex items-center gap-2"><Globe className="w-5 h-5"/> Website</a>}
                  {getSafeExternalUrl(user.socialLinks.portfolio) && <a href={getSafeExternalUrl(user.socialLinks.portfolio)} target="_blank" rel="noopener noreferrer" className="text-gray-600 dark:text-gray-400 hover:text-primary dark:hover:text-primary transition-colors flex items-center gap-2"><FileText className="w-5 h-5"/> Portfolio</a>}
                </div>
              </div>
            )}

            {(!user.bio &&
              !user.skills?.length &&
              !(user.role === 'alumni' && (user.alumniInfo?.company || user.alumniInfo?.position)) &&
              !(user.socialLinks && Object.values(user.socialLinks).some(Boolean))) && (
              <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm p-8 border border-gray-100 dark:border-gray-700 text-center">
                <p className="text-gray-500 dark:text-gray-400 mb-4">You haven't added any details to your about section yet.</p>
                <button
                  onClick={() => setIsEditing(true)}
                  className="px-6 py-2 bg-primary text-white rounded-lg font-medium hover:bg-primary-dark transition-colors"
                >
                  Complete Your Profile
                </button>
              </div>
            )}
          </motion.div>
        )}

        {/* Network Tab */}
        {!isEditing && activeTab === 'network' && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="grid grid-cols-2 gap-3 sm:gap-6"
          >
            {/* Followers */}
            <div className="bg-white dark:bg-gray-800/70 rounded-2xl border border-gray-200 dark:border-gray-700 p-3.5 sm:p-5 min-w-0">
              <h3 className="text-base sm:text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center">
                <Users className="w-4 h-4 sm:w-5 sm:h-5 mr-2 text-primary flex-shrink-0" />
                <span className="truncate">Followers ({network.followers.length})</span>
              </h3>
              <div className="space-y-3">
                {network.followers.length === 0 ? (
                  <p className="text-gray-500 dark:text-gray-400 italic text-sm">No followers yet.</p>
                ) : (
                  network.followers.map(follower => (
                    <div key={follower._id} className="bg-gray-50 dark:bg-gray-800 p-3 rounded-xl border border-gray-100 dark:border-gray-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div
                        className="flex items-center space-x-3 cursor-pointer hover:opacity-80 transition-opacity min-w-0 flex-1"
                        onClick={() => navigate(`/users/${follower._id}`)}
                      >
                        <UserAvatar src={follower.photo} name={follower.name} className="w-10 h-10 flex-shrink-0" />
                        <div className="min-w-0">
                          <h4 className="font-semibold text-sm text-gray-900 dark:text-white truncate">{follower.name}</h4>
                          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                            {follower.role === 'student' ? (follower.studentInfo?.course || 'Student') : (follower.alumniInfo?.company || 'Alumni')}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          onClick={() => navigate('/chat', { state: { startChatWith: follower.email } })}
                          title="Message"
                          className="p-2 bg-primary/10 text-primary hover:bg-primary hover:text-white rounded-lg transition-colors"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleRemoveFollower(follower)}
                          className="px-2 py-1.5 text-xs font-semibold bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 rounded-lg transition-colors"
                          title="Remove follower"
                        >
                          Remove
                        </button>
                        <button
                          onClick={() => setUserToBlock(follower)}
                          className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                          title="Block user"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Following */}
            <div className="bg-white dark:bg-gray-800/70 rounded-2xl border border-gray-200 dark:border-gray-700 p-3.5 sm:p-5 min-w-0">
              <h3 className="text-base sm:text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center">
                <Users className="w-4 h-4 sm:w-5 sm:h-5 mr-2 text-primary flex-shrink-0" />
                <span className="truncate">Following ({network.following.length})</span>
              </h3>
              <div className="space-y-3">
                {network.following.length === 0 ? (
                  <p className="text-gray-500 dark:text-gray-400 italic text-sm">Not following anyone yet.</p>
                ) : (
                  network.following.map(followingUser => (
                    <div key={followingUser._id} className="bg-gray-50 dark:bg-gray-800 p-3 rounded-xl border border-gray-100 dark:border-gray-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div
                        className="flex items-center space-x-3 cursor-pointer hover:opacity-80 transition-opacity min-w-0 flex-1"
                        onClick={() => navigate(`/users/${followingUser._id}`)}
                      >
                        <UserAvatar src={followingUser.photo} name={followingUser.name} className="w-10 h-10 flex-shrink-0" />
                        <div className="min-w-0">
                          <h4 className="font-semibold text-sm text-gray-900 dark:text-white truncate">{followingUser.name}</h4>
                          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                            {followingUser.role === 'student' ? (followingUser.studentInfo?.course || 'Student') : (followingUser.alumniInfo?.company || 'Alumni')}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          onClick={() => navigate('/chat', { state: { startChatWith: followingUser.email } })}
                          title="Message"
                          className="p-2 bg-primary/10 text-primary hover:bg-primary hover:text-white rounded-lg transition-colors"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleUnfollowFromProfile(followingUser)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 rounded-lg transition-colors"
                          title="Unfollow user"
                        >
                          <UserMinus className="w-3.5 h-3.5" /> Unfollow
                        </button>
                        <button
                          onClick={() => setUserToBlock(followingUser)}
                          className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                          title="Block user"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* Posts Tab */}
        {!isEditing && activeTab === 'posts' && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white dark:bg-gray-800 rounded-xl shadow-sm p-6"
          >
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-gray-900 dark:text-white flex items-center">
                <FileText className="w-5 h-5 mr-2 text-primary" />
                My Posts
              </h3>
              <button
                type="button"
                onClick={() => navigate('/forum', { state: { openCreatePost: true } })}
                className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors text-sm font-medium"
              >
                Create Post
              </button>
            </div>
            
            {loadingPosts ? (
              <div className="flex justify-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
              </div>
            ) : userPostsData?.data?.posts?.length > 0 ? (
              <div className="space-y-4">
                {userPostsData.data.posts.map(post => (
                  <div 
                    key={post._id} 
                    onClick={() => navigate('/forum', { state: { openPostId: post._id, openPostCategory: post.category } })}
                    className="border border-gray-100 dark:border-gray-700 rounded-xl p-4 hover:shadow-md transition-shadow cursor-pointer"
                  >
                    <h4 className="text-lg font-semibold text-gray-900 dark:text-white mb-2 hover:text-primary transition-colors">{post.title}</h4>
                    <p className="text-gray-600 dark:text-gray-300 text-sm line-clamp-2 mb-4">{post.content}</p>
                    <div className="flex items-center space-x-4 text-xs text-gray-500">
                      <span>{new Date(post.createdAt).toLocaleDateString()}</span>
                      <span>• {post.likes?.length || 0} Likes</span>
                      <span>• {post.comments?.length || 0} Comments</span>
                      <span>• {post.views || 0} Views</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8">
                <p className="text-gray-500 dark:text-gray-400 italic mb-4">You haven't created any posts yet.</p>
                <button
                  type="button"
                  onClick={() => navigate('/forum', { state: { openCreatePost: true } })}
                  className="px-6 py-2 bg-primary/10 text-primary rounded-lg font-medium hover:bg-primary hover:text-white transition-colors"
                >
                  Create Post
                </button>
              </div>
            )}
          </motion.div>
        )}

        {/* Projects Tab */}
        {!isEditing && activeTab === 'projects' && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white dark:bg-gray-800 rounded-xl shadow-sm p-6"
          >
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-gray-900 dark:text-white flex items-center">
                <FolderGit2 className="w-5 h-5 mr-2 text-primary" />
                My Projects
              </h3>
              <button
                type="button"
                onClick={() => navigate('/projects', { state: { openCreateProject: true } })}
                className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors text-sm font-medium"
              >
                Create Project
              </button>
            </div>
            
            {projectsLoading ? (
              <div className="flex justify-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
              </div>
            ) : projectsData?.projects?.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {projectsData.projects.map(project => (
                  <div key={project._id} className="border border-gray-100 dark:border-gray-700 rounded-xl p-5 hover:shadow-md transition-shadow flex flex-col h-full bg-gray-50 dark:bg-gray-900">
                    <div className="flex justify-between items-start mb-3">
                      <h4 className="text-lg font-bold text-gray-900 dark:text-white line-clamp-1">{project.title}</h4>
                      <div className="flex space-x-2">
                        {getSafeExternalUrl(project.githubLink) && <a href={getSafeExternalUrl(project.githubLink)} target="_blank" rel="noopener noreferrer" className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-white transition-colors"><Code className="w-4 h-4"/></a>}
                        {getSafeExternalUrl(project.liveLink) && <a href={getSafeExternalUrl(project.liveLink)} target="_blank" rel="noopener noreferrer" className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-white transition-colors"><ExternalLink className="w-4 h-4"/></a>}
                      </div>
                    </div>
                    <p className="text-gray-600 dark:text-gray-300 text-sm mb-4 line-clamp-3 flex-1">{project.description}</p>
                    <div className="flex flex-wrap gap-2">
                      {project.tags?.slice(0, 3).map((tag, i) => (
                        <span key={i} className="px-2 py-1 bg-primary/10 text-primary text-xs font-medium rounded-lg border border-primary/20">{tag}</span>
                      ))}
                      {project.tags?.length > 3 && <span className="px-2 py-1 bg-gray-200 dark:bg-gray-800 text-gray-600 dark:text-gray-400 text-xs font-medium rounded-lg">+{project.tags.length - 3}</span>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12">
                <FolderGit2 className="w-12 h-12 text-gray-500 mx-auto mb-4" />
                <p className="text-gray-500 italic mb-4">You haven't added any projects yet.</p>
                <button
                  type="button"
                  onClick={() => navigate('/projects', { state: { openCreateProject: true } })}
                  className="px-6 py-2 bg-primary/10 text-primary rounded-lg font-medium hover:bg-primary hover:text-white transition-colors"
                >
                  Create Project
                </button>
              </div>
            )}
          </motion.div>
        )}

      </div>

      <BlockUserModal
        isOpen={Boolean(userToBlock)}
        targetUser={userToBlock}
        isLoading={blockingUser}
        onClose={() => setUserToBlock(null)}
        onConfirm={handleConfirmBlockFromProfile}
      />
    </div>
  );
};

export default Profile;

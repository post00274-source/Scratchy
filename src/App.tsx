import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Gamepad2, Play, ChevronLeft, ChevronRight, Search, Star, TrendingUp, Info, Zap, Filter, Trophy, 
  User, Settings, Plus, MessageSquare, Bell, Heart, LogOut, Menu, X, Image as ImageIcon, 
  Link as LinkIcon, Send, Share2, Shield, Eye, BellRing, Palette, Globe, Camera, Edit,
  BadgeCheck, Award, Flame, ZapOff, ExternalLink, MoreVertical, Flag, Trash2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { QRCodeCanvas } from 'qrcode.react';
import Cropper from 'react-easy-crop';
import { 
  collection, query, where, onSnapshot, doc, setDoc, updateDoc, deleteDoc,
  addDoc, serverTimestamp, getDoc, getDocs, orderBy, limit, arrayUnion, arrayRemove,
  collectionGroup, getDocFromServer
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { db, auth, signInWithGoogle, logOut } from './firebase';

// --- Connection Test ---
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'games', 'connection-test'));
    console.log("Firestore connection successful");
  } catch (error) {
    if(error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration. The client is offline.");
    }
    console.error("Firestore connection test failed:", error);
  }
}
testConnection();

// --- Error Handling ---
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email || undefined,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId || undefined,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Types ---

interface Comment {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  text: string;
  timestamp: any;
}

interface Game {
  id: string;
  scratchId?: string;
  title: string;
  creatorId: string;
  creatorName: string;
  creatorAvatar: string;
  thumbnail: string;
  images: string[];
  description: string;
  category: string;
  rating: number;
  ratings?: Record<string, number>; // userId -> rating (1-5)
  likes: string[]; // Array of user IDs
  timestamp: any;
}

interface UserProfile {
  id: string;
  name: string;
  username: string;
  email: string;
  avatar: string;
  banner?: string;
  bio: string;
  status?: string;
  selectedFrameId?: string;
  selectedBadgeIds?: string[];
  badges: string[];
  joinedDate: string;
  publishedGames: string[];
  followers?: string[];
  following?: string[];
  friends?: string[];
  hasCompletedOnboarding?: boolean;
  settings?: {
    emailNotifications: boolean;
    publicProfile: boolean;
    darkMode: boolean;
    animatedBackground: boolean;
    showOnlineStatus: boolean;
    allowComments: boolean;
  };
}

interface Achievement {
  id: string;
  title: string;
  description: string;
  category: 'social' | 'games' | 'activity' | 'special';
  targetValue: number;
  rewardType: 'badge' | 'frame';
  rewardId: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
}

interface UserAchievement {
  userId: string;
  achievementId: string;
  currentValue: number;
  completed: boolean;
  completedAt?: any;
}

interface ProfileFrame {
  id: string;
  name: string;
  image: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  effect?: string;
}

interface Badge {
  id: string;
  name: string;
  icon: string;
  color: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  description: string;
}

interface ChatMessage {
  id: string;
  senderId: string;
  receiverId: string;
  text: string;
  timestamp: any;
  read: boolean;
}

interface Notification {
  id: string;
  type: 'like' | 'follow' | 'comment' | 'message' | 'system' | 'rating';
  senderId: string;
  senderName: string;
  senderAvatar: string;
  gameId?: string;
  gameTitle?: string;
  text: string;
  timestamp: any;
  read: boolean;
}

// --- Initial Data ---

const CATEGORIES = ['All', 'Platformer', 'Adventure', 'Arcade', 'Skill', 'Racing'];

const BADGES: Badge[] = [
  { id: 'newcomer', name: 'Newcomer', icon: 'Award', color: 'text-blue-400', rarity: 'common', description: 'Joined the community' },
  { id: 'game_dev_1', name: 'Junior Dev', icon: 'Gamepad2', color: 'text-green-400', rarity: 'common', description: 'Published 1 game' },
  { id: 'game_dev_5', name: 'Senior Dev', icon: 'Zap', color: 'text-yellow-400', rarity: 'rare', description: 'Published 5 games' },
  { id: 'game_dev_10', name: 'Master Architect', icon: 'Trophy', color: 'text-purple-400', rarity: 'epic', description: 'Published 10 games' },
  { id: 'social_butterfly', name: 'Social Butterfly', icon: 'Heart', color: 'text-pink-400', rarity: 'rare', description: 'Followed 10 users' },
  { id: 'popular', name: 'Rising Star', icon: 'Star', color: 'text-orange-400', rarity: 'rare', description: 'Received 10 likes' },
  { id: 'legend', name: 'Community Legend', icon: 'Shield', color: 'text-red-500', rarity: 'legendary', description: 'Received 100 likes' },
  { id: 'chatter', name: 'Chatterbox', icon: 'MessageSquare', color: 'text-indigo-400', rarity: 'common', description: 'Sent 50 messages' },
  { id: 'fire_starter', name: 'Fire Starter', icon: 'Flame', color: 'text-orange-500', rarity: 'epic', description: 'Animated fire effect!' },
  { id: 'glass_master', name: 'Glass Master', icon: 'Shield', color: 'text-white', rarity: 'epic', description: 'Glassy shine effect!' },
];

const FRAMES: ProfileFrame[] = [
  { id: 'neon_blue', name: 'Neon Blue', image: 'linear-gradient(45deg, #3b82f6, #60a5fa)', rarity: 'common' },
  { id: 'sunset', name: 'Sunset Glow', image: 'linear-gradient(45deg, #f59e0b, #ef4444)', rarity: 'rare' },
  { id: 'emerald', name: 'Emerald Knight', image: 'linear-gradient(45deg, #10b981, #34d399)', rarity: 'rare' },
  { id: 'royal', name: 'Royal Purple', image: 'linear-gradient(45deg, #8b5cf6, #d946ef)', rarity: 'epic', effect: 'animate-pulse' },
  { id: 'golden', name: 'Golden Legend', image: 'linear-gradient(45deg, #fbbf24, #f59e0b, #fbbf24)', rarity: 'legendary', effect: 'animate-bounce shadow-[0_0_20px_rgba(251,191,36,0.5)]' },
  { id: 'void', name: 'The Void', image: 'linear-gradient(45deg, #111827, #374151, #111827)', rarity: 'legendary', effect: 'animate-spin-slow border-2 border-white/20' },
  { id: 'fire_frame', name: 'Inferno', image: 'linear-gradient(45deg, #ff4d00, #ff8800, #ff4d00)', rarity: 'legendary', effect: 'animate-gradient-move animate-fire-glow' },
  { id: 'glass_frame', name: 'Crystal', image: 'rgba(255, 255, 255, 0.1)', rarity: 'epic', effect: 'glass animate-glass-shine-container' },
  { id: 'rainbow', name: 'Prism', image: 'linear-gradient(45deg, #ff0000, #ff7f00, #ffff00, #00ff00, #0000ff, #4b0082, #8b00ff)', rarity: 'legendary', effect: 'animate-gradient-move' },
];

const ACHIEVEMENTS: Achievement[] = [
  { id: 'pub_1', title: 'First Steps', description: 'Publish your first game', category: 'games', targetValue: 1, rewardType: 'badge', rewardId: 'game_dev_1', rarity: 'common' },
  { id: 'pub_5', title: 'Game Maker', description: 'Publish 5 games', category: 'games', targetValue: 5, rewardType: 'badge', rewardId: 'game_dev_5', rarity: 'rare' },
  { id: 'pub_10', title: 'Studio Lead', description: 'Publish 10 games', category: 'games', targetValue: 10, rewardType: 'frame', rewardId: 'royal', rarity: 'epic' },
  { id: 'likes_10', title: 'Getting Noticed', description: 'Get 10 likes on your games', category: 'social', targetValue: 10, rewardType: 'badge', rewardId: 'popular', rarity: 'rare' },
  { id: 'likes_100', title: 'Superstar', description: 'Get 100 likes on your games', category: 'social', targetValue: 100, rewardType: 'frame', rewardId: 'golden', rarity: 'legendary' },
  { id: 'follow_10', title: 'Networker', description: 'Follow 10 other creators', category: 'social', targetValue: 10, rewardType: 'badge', rewardId: 'social_butterfly', rarity: 'rare' },
  { id: 'msg_50', title: 'Talkative', description: 'Send 50 messages in chat', category: 'activity', targetValue: 50, rewardType: 'badge', rewardId: 'chatter', rarity: 'common' },
  { id: 'join_special', title: 'Early Bird', description: 'Be one of the first members', category: 'special', targetValue: 1, rewardType: 'frame', rewardId: 'neon_blue', rarity: 'common' },
  { id: 'fire_mastery', title: 'Fire Mastery', description: 'Get 500 likes on your games', category: 'social', targetValue: 500, rewardType: 'frame', rewardId: 'fire_frame', rarity: 'legendary' },
  { id: 'glass_collector', title: 'Crystal Clear', description: 'Follow 50 creators', category: 'social', targetValue: 50, rewardType: 'badge', rewardId: 'glass_master', rarity: 'epic' },
];

// --- Utilities ---

const createNotification = async (userId: string, data: Omit<Notification, 'id' | 'timestamp' | 'read'>) => {
  try {
    await addDoc(collection(db, 'users', userId, 'notifications'), {
      ...data,
      timestamp: serverTimestamp(),
      read: false
    });
  } catch (error) {
    console.error('Error creating notification:', error);
  }
};

const compressImage = (file: File, maxWidth: number, maxHeight: number): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height *= maxWidth / width;
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width *= maxHeight / height;
            height = maxHeight;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        // Use JPEG with 0.7 quality to significantly reduce size
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = reject;
    };
    reader.onerror = reject;
  });
};

const getCroppedImg = async (imageSrc: string, pixelCrop: any): Promise<string> => {
  const image = new Image();
  image.src = imageSrc;
  await new Promise((resolve) => { image.onload = resolve; });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    return '';
  }

  canvas.width = pixelCrop.width;
  canvas.height = pixelCrop.height;

  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    pixelCrop.width,
    pixelCrop.height
  );

  return canvas.toDataURL('image/jpeg', 0.8);
};

const getScratchId = (game: Game) => {
  if (game.scratchId) return game.scratchId;
  const match = game.thumbnail.match(/project\/(\d+)_/);
  return match ? match[1] : game.id;
};

// --- Main Component ---

// --- Components ---

function ProfileAvatar({ user, size = 'md', className = '' }: { user: UserProfile | null, size?: 'sm' | 'md' | 'lg' | 'xl', className?: string }) {
  if (!user) return null;

  const frame = FRAMES.find(f => f.id === user.selectedFrameId);
  
  const sizeClasses = {
    sm: 'w-8 h-8',
    md: 'w-12 h-12',
    lg: 'w-24 h-24',
    xl: 'w-32 h-32'
  };

  const frameSizeClasses = {
    sm: 'p-[2px]',
    md: 'p-[3px]',
    lg: 'p-[6px]',
    xl: 'p-[8px]'
  };

  return (
    <div className={`relative inline-block ${className}`}>
      {frame ? (
        <div 
          className={`rounded-full ${frameSizeClasses[size]} ${frame.effect || ''}`}
          style={{ background: frame.image }}
        >
          <div className="bg-black rounded-full p-[2px]">
            <img 
              src={user.avatar} 
              className={`${sizeClasses[size]} rounded-full object-cover`} 
              alt={user.name} 
              referrerPolicy="no-referrer"
            />
          </div>
        </div>
      ) : (
        <img 
          src={user.avatar} 
          className={`${sizeClasses[size]} rounded-full object-cover border-2 border-indigo-500/20`} 
          alt={user.name} 
          referrerPolicy="no-referrer"
        />
      )}
      
      {/* Online Status Indicator */}
      {user.settings?.showOnlineStatus !== false && (
        <div className={`absolute bottom-0 right-0 rounded-full border-2 border-black bg-green-500 ${size === 'xl' ? 'w-6 h-6' : size === 'lg' ? 'w-5 h-5' : 'w-3 h-3'}`} />
      )}

      {/* Badge Indicator */}
      {user.selectedBadgeIds && user.selectedBadgeIds.length > 0 && (
        <div className={`absolute -top-1 -right-1 z-10 ${size === 'xl' ? 'scale-125' : size === 'lg' ? 'scale-110' : 'scale-75'}`}>
          <BadgeIcon badgeId={user.selectedBadgeIds[0]} size="sm" />
        </div>
      )}
    </div>
  );
}

interface BadgeIconProps {
  badgeId: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const BadgeIcon: React.FC<BadgeIconProps> = ({ badgeId, className, size = 'md' }) => {
  const badge = BADGES.find(b => b.id === badgeId);
  if (!badge) return null;

  const Icon = {
    Award, Gamepad2, Zap, Trophy, Heart, Star, Shield, MessageSquare, Flame
  }[badge.icon] || Award;

  const sizeClasses = size === 'sm' ? 'w-3 h-3' : size === 'lg' ? 'w-6 h-6' : 'w-4 h-4';
  const containerClasses = size === 'sm' ? 'p-1' : size === 'lg' ? 'p-2' : 'p-1.5';

  const animationClass = badge.id === 'fire_starter' ? 'animate-fire-glow' : 
                        badge.id === 'glass_master' ? 'animate-glass-shine-container' : 
                        badge.rarity === 'legendary' ? 'animate-float' : '';

  return (
    <div className={`group relative ${containerClasses} rounded-lg bg-white/5 hover:bg-white/10 transition-colors cursor-help ${animationClass} ${className || ''}`}>
      <Icon className={`${sizeClasses} ${badge.color}`} />
      
      {/* Tooltip */}
      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2 py-1 bg-black/90 backdrop-blur-md rounded text-[10px] font-bold text-white whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 border border-white/10">
        <p className="text-indigo-400">{badge.name}</p>
        <p className="text-white/60 font-normal">{badge.description}</p>
      </div>
    </div>
  );
}

function AchievementsView({ achievements, userAchievements, currentUser }: { 
  achievements: Achievement[], 
  userAchievements: UserAchievement[],
  currentUser: UserProfile | null
}) {
  const categories = ['All', 'games', 'social', 'activity', 'special'];
  const [selectedCategory, setSelectedCategory] = useState('All');

  const filteredAchievements = achievements.filter(a => 
    selectedCategory === 'All' || a.category === selectedCategory
  );

  return (
    <div className="max-w-6xl mx-auto p-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <h1 className="text-4xl font-black text-white mb-2 flex items-center gap-3">
            <Trophy className="w-10 h-10 text-yellow-400" />
            Achievements
          </h1>
          <p className="text-indigo-200/60">Complete tasks to earn exclusive badges and profile frames.</p>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar">
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${
                selectedCategory === cat 
                  ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/20' 
                  : 'bg-white/5 text-white/60 hover:bg-white/10'
              }`}
            >
              {cat.charAt(0).toUpperCase() + cat.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredAchievements.map(achievement => {
          const progress = userAchievements.find(ua => ua.achievementId === achievement.id);
          const currentVal = progress?.currentValue || 0;
          const percent = Math.min(100, (currentVal / achievement.targetValue) * 100);
          const isCompleted = progress?.completed || false;

          return (
            <motion.div
              key={achievement.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className={`group relative p-6 rounded-3xl glass border transition-all ${
                isCompleted ? 'border-indigo-500/50 bg-indigo-500/5' : 'border-white/10 hover:border-white/20'
              }`}
            >
              <div className="flex justify-between items-start mb-4">
                <div className={`p-3 rounded-2xl ${
                  achievement.rarity === 'legendary' ? 'bg-red-500/20 text-red-400' :
                  achievement.rarity === 'epic' ? 'bg-purple-500/20 text-purple-400' :
                  achievement.rarity === 'rare' ? 'bg-yellow-500/20 text-yellow-400' :
                  'bg-blue-500/20 text-blue-400'
                }`}>
                  {achievement.rewardType === 'badge' ? <Award className="w-6 h-6" /> : <Palette className="w-6 h-6" />}
                </div>
                <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded-lg ${
                  achievement.rarity === 'legendary' ? 'bg-red-500/20 text-red-400' :
                  achievement.rarity === 'epic' ? 'bg-purple-500/20 text-purple-400' :
                  achievement.rarity === 'rare' ? 'bg-yellow-500/20 text-yellow-400' :
                  'bg-blue-500/20 text-blue-400'
                }`}>
                  {achievement.rarity}
                </span>
              </div>

              <h3 className="text-lg font-bold text-white mb-1">{achievement.title}</h3>
              <p className="text-sm text-white/60 mb-6">{achievement.description}</p>

              <div className="space-y-2">
                <div className="flex justify-between text-xs font-bold">
                  <span className="text-white/40">Progress</span>
                  <span className="text-white">{currentVal} / {achievement.targetValue}</span>
                </div>
                <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: `${percent}%` }}
                    className={`h-full rounded-full ${
                      isCompleted ? 'bg-indigo-500 shadow-[0_0_10px_rgba(99,102,241,0.5)]' : 'bg-white/20'
                    }`}
                  />
                </div>
              </div>

              {isCompleted && (
                <div className="absolute top-4 right-4">
                  <div className="bg-indigo-500 p-1 rounded-full">
                    <BadgeCheck className="w-4 h-4 text-white" />
                  </div>
                </div>
              )}

              <div className="mt-6 pt-6 border-t border-white/5 flex items-center gap-3">
                <div className="text-[10px] font-bold text-white/40 uppercase tracking-wider">Reward</div>
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10">
                  {achievement.rewardType === 'badge' ? (
                    <>
                      <BadgeIcon badgeId={achievement.rewardId} size="sm" />
                      <span className="text-xs font-bold text-white">Badge</span>
                    </>
                  ) : (
                    <>
                      <div className="w-4 h-4 rounded-full" style={{ background: FRAMES.find(f => f.id === achievement.rewardId)?.image }} />
                      <span className="text-xs font-bold text-white">Frame</span>
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

function CustomizationModal({ user, onUpdate, onClose }: { 
  user: UserProfile, 
  onUpdate: (updates: Partial<UserProfile>) => void,
  onClose: () => void 
}) {
  const [activeTab, setActiveTab] = useState<'frames' | 'badges' | 'status'>('frames');
  const [selectedFrame, setSelectedFrame] = useState(user.selectedFrameId || '');
  const [selectedBadges, setSelectedBadges] = useState<string[]>(user.selectedBadgeIds || []);
  const [status, setStatus] = useState(user.status || '');

  const earnedFrames = FRAMES.filter(f => (user.badges || []).includes(f.id) || user.id === 'admin');
  const earnedBadges = BADGES.filter(b => (user.badges || []).includes(b.id));

  const handleSave = () => {
    onUpdate({
      selectedFrameId: selectedFrame,
      selectedBadgeIds: selectedBadges,
      status: status
    });
    onClose();
  };

  const toggleBadge = (id: string) => {
    if (selectedBadges.includes(id)) {
      setSelectedBadges(prev => prev.filter(b => b !== id));
    } else if (selectedBadges.length < 5) {
      setSelectedBadges(prev => [...prev, id]);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
      />
      
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 20 }}
        className="relative w-full max-w-2xl glass rounded-[2.5rem] overflow-hidden shadow-2xl border border-white/10"
      >
        <div className="p-8 border-b border-white/10 flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-black text-white">Customize Profile</h2>
            <p className="text-sm text-white/60">Personalize your appearance in the community.</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-xl transition-colors">
            <X className="w-6 h-6 text-white" />
          </button>
        </div>

        <div className="flex border-b border-white/10">
          {(['frames', 'badges', 'status'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 py-4 text-sm font-bold transition-all border-b-2 ${
                activeTab === tab ? 'border-indigo-500 text-white bg-indigo-500/5' : 'border-transparent text-white/40 hover:text-white/60'
              }`}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        <div className="p-8 max-h-[60vh] overflow-y-auto no-scrollbar">
          {activeTab === 'frames' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              <button
                onClick={() => setSelectedFrame('')}
                className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-3 ${
                  selectedFrame === '' ? 'border-indigo-500 bg-indigo-500/10' : 'border-white/5 hover:border-white/10 bg-white/5'
                }`}
              >
                <div className="w-16 h-16 rounded-full border-2 border-dashed border-white/20 flex items-center justify-center">
                  <X className="w-6 h-6 text-white/20" />
                </div>
                <span className="text-xs font-bold text-white">No Frame</span>
              </button>
              {FRAMES.map(frame => {
                const isEarned = (user.badges || []).includes(frame.id) || user.id === 'admin';
                return (
                  <button
                    key={frame.id}
                    disabled={!isEarned}
                    onClick={() => setSelectedFrame(frame.id)}
                    className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-3 relative ${
                      selectedFrame === frame.id ? 'border-indigo-500 bg-indigo-500/10' : 'border-white/5 hover:border-white/10 bg-white/5'
                    } ${!isEarned ? 'opacity-40 grayscale cursor-not-allowed' : ''}`}
                  >
                    <div 
                      className={`w-16 h-16 rounded-full p-1.5 ${frame.effect || ''}`}
                      style={{ background: frame.image }}
                    >
                      <img src={user.avatar} className="w-full h-full rounded-full object-cover border border-black" alt="" />
                    </div>
                    <span className="text-xs font-bold text-white">{frame.name}</span>
                    {!isEarned && <ZapOff className="absolute top-2 right-2 w-3 h-3 text-white/40" />}
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'badges' && (
            <div className="space-y-6">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-bold text-white/60">Select up to 5 badges</h3>
                <span className="text-xs font-bold text-indigo-400">{selectedBadges.length} / 5</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {BADGES.map(badge => {
                  const isEarned = (user.badges || []).includes(badge.id);
                  const isSelected = selectedBadges.includes(badge.id);
                  return (
                    <button
                      key={badge.id}
                      disabled={!isEarned}
                      onClick={() => toggleBadge(badge.id)}
                      className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-3 relative ${
                        isSelected ? 'border-indigo-500 bg-indigo-500/10' : 'border-white/5 hover:border-white/10 bg-white/5'
                      } ${!isEarned ? 'opacity-40 grayscale cursor-not-allowed' : ''}`}
                    >
                      <BadgeIcon badgeId={badge.id} />
                      <span className="text-xs font-bold text-white text-center">{badge.name}</span>
                      {!isEarned && <ZapOff className="absolute top-2 right-2 w-3 h-3 text-white/40" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'status' && (
            <div className="space-y-4">
              <label className="text-sm font-bold text-white/60">Custom Status</label>
              <div className="relative">
                <input
                  type="text"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  placeholder="What's on your mind?"
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-6 py-4 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  maxLength={100}
                />
                <div className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-white/20">
                  {status.length}/100
                </div>
              </div>
              <div className="p-6 rounded-3xl bg-indigo-500/5 border border-indigo-500/20">
                <h4 className="text-xs font-bold text-indigo-400 uppercase tracking-widest mb-4">Preview</h4>
                <div className="flex items-center gap-4">
                  <ProfileAvatar user={user} size="md" />
                  <div>
                    <h3 className="font-bold text-white">{user.name}</h3>
                    <p className="text-sm text-white/60 italic">"{status || 'No status set'}"</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="p-8 border-t border-white/10 flex gap-4">
          <button
            onClick={onClose}
            className="flex-1 py-4 rounded-2xl bg-white/5 text-white font-bold hover:bg-white/10 transition-all"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="flex-1 py-4 rounded-2xl bg-indigo-500 text-white font-bold hover:bg-indigo-600 transition-all shadow-lg shadow-indigo-500/20"
          >
            Save Changes
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function DiscoverView({ games, onLike, onVisitUser, currentUser, onRate, onPlay, onDelete, onShare }: { 
  games: Game[], 
  onLike: (id: string) => void, 
  onVisitUser: (id: string) => void,
  currentUser: UserProfile | null,
  onRate: (id: string, rating: number) => void,
  onPlay: (id: string) => void,
  onDelete?: (id: string) => void,
  onShare?: (game: Game) => void
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setActiveMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const scrollTop = e.currentTarget.scrollTop;
    const height = e.currentTarget.clientHeight;
    const index = Math.round(scrollTop / height);
    if (index !== currentIndex) {
      setCurrentIndex(index);
    }
  };

  return (
    <div 
      className="h-screen overflow-y-scroll snap-y snap-mandatory no-scrollbar bg-black"
      onScroll={handleScroll}
    >
      {games.length > 0 ? (
        games.map((game, index) => (
          <div key={game.id} className="h-screen w-full snap-start relative flex items-center justify-center">
            {/* Background Image with Blur */}
            <div className="absolute inset-0 overflow-hidden">
              <img src={game.thumbnail} className="w-full h-full object-cover blur-3xl opacity-30" alt="" referrerPolicy="no-referrer" />
              <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black" />
            </div>

            {/* Content Container */}
            <div className="relative z-10 w-full max-w-4xl aspect-video glass rounded-[2.5rem] overflow-hidden shadow-2xl flex flex-col md:flex-row">
              {/* Game Preview */}
              <div className="flex-1 bg-black relative group cursor-pointer" onClick={() => onPlay(game.id)}>
                <img src={game.thumbnail} className="w-full h-full object-contain" alt="" referrerPolicy="no-referrer" />
                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="p-6 bg-white/20 backdrop-blur-md rounded-full">
                    <Play className="w-12 h-12 text-white fill-current" />
                  </div>
                </div>
              </div>

              {/* Game Info Sidebar (TikTok Style) */}
              <div className="w-full md:w-80 p-8 flex flex-col justify-between bg-black/40 backdrop-blur-xl border-l border-white/10">
                <div className="space-y-6">
                  <div className="flex items-center gap-4 cursor-pointer" onClick={() => onVisitUser(game.creatorId)}>
                    <img src={game.creatorAvatar} className="w-12 h-12 rounded-full border-2 border-indigo-500" alt="" />
                    <div>
                      <h3 className="font-bold text-white truncate">{game.creatorName}</h3>
                      <p className="text-xs text-indigo-300/60">Creator</p>
                    </div>
                  </div>

                  <div>
                    <h2 className="text-2xl font-bold text-white mb-2">{game.title}</h2>
                    <p className="text-sm text-indigo-100/70 line-clamp-4">{game.description}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map(star => (
                        <Star 
                          key={star} 
                          className={`w-4 h-4 ${game.rating >= star ? 'text-yellow-400 fill-current' : 'text-white/20'}`} 
                          onClick={() => onRate(game.id, star)}
                        />
                      ))}
                    </div>
                    <span className="text-sm font-bold text-white">{game.rating.toFixed(1)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-around mt-8">
                  <button 
                    onClick={() => onLike(game.id)}
                    className="flex flex-col items-center gap-1 group"
                  >
                    <div className={`p-4 rounded-full glass transition-all group-hover:scale-110 ${currentUser && game.likes.includes(currentUser.id) ? 'bg-red-500/20' : ''}`}>
                      <Heart className={`w-6 h-6 ${currentUser && game.likes.includes(currentUser.id) ? 'text-red-500 fill-current' : 'text-white'}`} />
                    </div>
                    <span className="text-xs font-bold text-white">{game.likes.length}</span>
                  </button>

                  <button className="flex flex-col items-center gap-1 group">
                    <div className="p-4 rounded-full glass transition-all group-hover:scale-110">
                      <MessageSquare className="w-6 h-6 text-white" />
                    </div>
                    <span className="text-xs font-bold text-white">Chat</span>
                  </button>

                  <button 
                    onClick={() => onShare?.(game)}
                    className="flex flex-col items-center gap-1 group"
                  >
                    <div className="p-4 rounded-full glass transition-all group-hover:scale-110">
                      <Share2 className="w-6 h-6 text-white" />
                    </div>
                    <span className="text-xs font-bold text-white">Share</span>
                  </button>

                  <div className="relative" ref={activeMenuId === game.id ? menuRef : null}>
                    <button 
                      onClick={() => setActiveMenuId(activeMenuId === game.id ? null : game.id)}
                      className="flex flex-col items-center gap-1 group"
                    >
                      <div className="p-4 rounded-full glass transition-all group-hover:scale-110">
                        <MoreVertical className="w-6 h-6 text-white" />
                      </div>
                      <span className="text-xs font-bold text-white">More</span>
                    </button>

                    <AnimatePresence>
                      {activeMenuId === game.id && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.95, x: 20 }}
                          animate={{ opacity: 1, scale: 1, x: 0 }}
                          exit={{ opacity: 0, scale: 0.95, x: 20 }}
                          className="absolute right-full bottom-0 mr-4 w-48 glass-dark rounded-2xl overflow-hidden shadow-2xl z-50 border border-white/10"
                        >
                          <div className="p-2 space-y-1">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                alert('Game reported. Our moderators will review it.');
                                setActiveMenuId(null);
                              }}
                              className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/10 rounded-xl transition-colors text-sm font-medium text-white"
                            >
                              <Flag className="w-4 h-4 text-yellow-400" /> Report
                            </button>
                            {currentUser?.id === game.creatorId && onDelete && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDelete(game.id);
                                  setActiveMenuId(null);
                                }}
                                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-red-500/20 rounded-xl transition-colors text-sm font-medium text-red-400"
                              >
                                <Trash2 className="w-4 h-4" /> Remove
                              </button>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </div>

            {/* Scroll Indicator */}
            <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 opacity-30">
              <p className="text-xs font-bold text-white uppercase tracking-widest">Scroll for more</p>
              <motion.div 
                animate={{ y: [0, 10, 0] }} 
                transition={{ repeat: Infinity, duration: 2 }}
                className="w-1 h-8 bg-white rounded-full"
              />
            </div>
          </div>
        ))
      ) : (
        <div className="h-screen flex items-center justify-center text-white">
          Loading Discover Feed...
        </div>
      )}
    </div>
  );
}

export default function App() {
  // State
  const [games, setGames] = useState<Game[]>([]);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [playerType, setPlayerType] = useState<'scratch' | 'turbowarp'>('turbowarp');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'home' | 'profile' | 'settings' | 'notifications' | 'user' | 'chat' | 'discover' | 'achievements' | 'search-users'>('home');
  const [viewingUser, setViewingUser] = useState<UserProfile | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [userAchievements, setUserAchievements] = useState<UserAchievement[]>([]);
  const [showCustomizationModal, setShowCustomizationModal] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<UserProfile[]>([]);
  const [isSearchingUsers, setIsSearchingUsers] = useState(false);
  const [showQRModal, setShowQRModal] = useState<{ url: string, title: string } | null>(null);
  
  // User Search Logic
  useEffect(() => {
    if (!userSearchQuery.trim()) {
      setUserSearchResults([]);
      return;
    }

    const delayDebounceFn = setTimeout(async () => {
      setIsSearchingUsers(true);
      try {
        const q = query(
          collection(db, 'users'),
          where('name', '>=', userSearchQuery),
          where('name', '<=', userSearchQuery + '\uf8ff'),
          limit(10)
        );
        const querySnapshot = await getDocs(q);
        const results = querySnapshot.docs.map(doc => doc.data() as UserProfile);
        setUserSearchResults(results);
      } catch (error) {
        console.error('Error searching users:', error);
      } finally {
        setIsSearchingUsers(false);
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [userSearchQuery]);

  // Derived State
  const selectedGame = useMemo(() => 
    games.find(g => g.id === selectedGameId) || null
  , [games, selectedGameId]);

  // Modals
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [sharingGame, setSharingGame] = useState<Game | null>(null);
  const [commentText, setCommentText] = useState('');
  const [toast, setToast] = useState<{ message: string, type: 'success' | 'info' } | null>(null);

  // Firebase Auth & User Profile Listener
  useEffect(() => {
    let unsubscribeUser: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setIsAuthLoading(true);
        // Set up real-time listener for user profile
        const userRef = doc(db, 'users', user.uid);
        
        unsubscribeUser = onSnapshot(userRef, async (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data() as UserProfile;
            
            // Ensure essential arrays exist
            if (!data.badges) data.badges = ['newcomer'];
            if (!data.publishedGames) data.publishedGames = [];
            if (!data.followers) data.followers = [];
            if (!data.following) data.following = [];
            if (!data.friends) data.friends = [];

            // Ensure username exists for old users
            if (!data.username) {
              const username = data.name.toLowerCase().replace(/\s+/g, '_') + '_' + user.uid.slice(0, 4);
              await updateDoc(userRef, { username });
              // The listener will fire again with the updated username
            } else {
              setCurrentUser(data);
              setIsAuthLoading(false);
            }
          } else {
            // Create new user if doesn't exist
            const baseUsername = (user.displayName || 'gamer').toLowerCase().replace(/\s+/g, '_');
            const newUser: UserProfile = {
              id: user.uid,
              name: user.displayName || 'Gamer',
              username: baseUsername + '_' + user.uid.slice(0, 4),
              email: user.email || '',
              avatar: user.photoURL || `https://picsum.photos/seed/${user.uid}/100/100`,
              bio: 'New to the community!',
              badges: ['newcomer'],
              joinedDate: new Date().toLocaleDateString(),
              publishedGames: [],
              followers: [],
              following: [],
              friends: [],
              hasCompletedOnboarding: false
            };
            await setDoc(userRef, newUser);
            // Listener will pick this up
          }
        }, (error) => {
          console.error('User profile listener error:', error);
          setIsAuthLoading(false);
        });
      } else {
        setCurrentUser(null);
        setIsAuthLoading(false);
        if (unsubscribeUser) {
          unsubscribeUser();
          unsubscribeUser = null;
        }
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeUser) unsubscribeUser();
    };
  }, []);

  // Firebase Notifications Listener
  useEffect(() => {
    if (!currentUser) {
      setNotifications([]);
      return;
    }
    const q = query(collection(db, 'users', currentUser.id, 'notifications'), orderBy('timestamp', 'desc'), limit(50));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setNotifications(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Notification)));
    }, (error) => {
      console.error('Notification listener error:', error);
    });
    return () => unsubscribe();
  }, [currentUser?.id]);

  // Firebase Unread Messages Listener
  useEffect(() => {
    if (!currentUser) {
      setUnreadMessagesCount(0);
      return;
    }
    
    // Use collectionGroup to find all unread messages for this user
    const q = query(
      collectionGroup(db, 'messages'), 
      where('receiverId', '==', currentUser.id),
      where('read', '==', false)
    );
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setUnreadMessagesCount(snapshot.size);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'messages-group');
    });
    
    return () => unsubscribe();
  }, [currentUser?.id]);

  // Deep Linking Support
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gameId = params.get('game');
    const userId = params.get('user');

    if (gameId) {
      setSelectedGameId(gameId);
    } else if (userId) {
      handleVisitUser(userId);
    }
  }, [games]); // Re-run when games are loaded to ensure we can find the game if it's in the list
  // Firebase Games Listener
  useEffect(() => {
    const q = query(collection(db, 'games'), orderBy('timestamp', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const gamesList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Game));
      setGames(gamesList);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'games');
    });
    return () => unsubscribe();
  }, []);

  // Firebase Achievements Listener
  useEffect(() => {
    if (!currentUser) {
      setUserAchievements([]);
      return;
    }
    const q = query(collection(db, 'users', currentUser.id, 'achievements'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setUserAchievements(snapshot.docs.map(doc => doc.data() as UserAchievement));
    }, (error) => {
      console.error('Achievement listener error:', error);
    });
    return () => unsubscribe();
  }, [currentUser?.id]);

  // Sync like achievements
  useEffect(() => {
    if (!currentUser || games.length === 0) return;
    
    const userGames = games.filter(g => g.creatorId === currentUser.id);
    const totalLikes = userGames.reduce((acc, game) => acc + (game.likes?.length || 0), 0);
    
    const syncLikes = async () => {
      const likes10 = ACHIEVEMENTS.find(a => a.id === 'likes_10');
      const likes100 = ACHIEVEMENTS.find(a => a.id === 'likes_100');
      
      if (likes10 && totalLikes >= likes10.targetValue) {
        const progress = userAchievements.find(ua => ua.achievementId === 'likes_10');
        if (!progress || !progress.completed) {
          await updateAchievementProgress('likes_10', likes10.targetValue);
        }
      }
      
      if (likes100 && totalLikes >= likes100.targetValue) {
        const progress = userAchievements.find(ua => ua.achievementId === 'likes_100');
        if (!progress || !progress.completed) {
          await updateAchievementProgress('likes_100', likes100.targetValue);
        }
      }
    };
    
    syncLikes();
  }, [currentUser?.id, games, userAchievements]);

  // Achievement Tracking Logic
  const updateAchievementProgress = async (achievementId: string, value: number) => {
    if (!currentUser) return;
    
    const achievement = ACHIEVEMENTS.find(a => a.id === achievementId);
    if (!achievement) return;

    const progressRef = doc(db, 'users', currentUser.id, 'achievements', achievementId);
    const existingProgress = userAchievements.find(ua => ua.achievementId === achievementId);
    
    const currentVal = (existingProgress?.currentValue || 0) + value;
    const isCompleted = currentVal >= achievement.targetValue;

    try {
      await setDoc(progressRef, {
        userId: currentUser.id,
        achievementId,
        currentValue: currentVal,
        completed: isCompleted,
        completedAt: isCompleted && !existingProgress?.completed ? serverTimestamp() : (existingProgress?.completedAt || null)
      }, { merge: true });

      // If just completed, award the reward
      if (isCompleted && !existingProgress?.completed) {
        const userRef = doc(db, 'users', currentUser.id);
        await updateDoc(userRef, {
          badges: arrayUnion(achievement.rewardId)
        });
        showToast(`Achievement Unlocked: ${achievement.title}!`, 'success');
      }
    } catch (error) {
      console.error('Error updating achievement progress:', error);
    }
  };

  const handleRedeemCode = async (inputCode: string) => {
    if (!currentUser) return;
    
    const code = inputCode.trim().toLowerCase();
    
    if (code === 'aissa20211' || code === 'scratchy2026') {
      try {
        const allBadgeIds = BADGES.map(b => b.id);
        const allFrameIds = FRAMES.map(f => f.id);
        const allRewardIds = ACHIEVEMENTS.map(a => a.rewardId);
        
        // Combine all possible IDs that grant access
        const allAccessIds = Array.from(new Set([...allBadgeIds, ...allFrameIds, ...allRewardIds]));
        
        // Update user profile with all badges/frames
        await updateDoc(doc(db, 'users', currentUser.id), {
          badges: allAccessIds,
          // Also set some default selections if they are empty
          selectedFrameId: currentUser.selectedFrameId || 'golden',
          selectedBadgeIds: (currentUser.selectedBadgeIds && currentUser.selectedBadgeIds.length > 0) 
            ? currentUser.selectedBadgeIds 
            : allBadgeIds.slice(0, 5)
        });
        
        // Complete all achievements in Firestore
        const batchPromises = ACHIEVEMENTS.map(achievement => {
          const progressRef = doc(db, 'users', currentUser.id, 'achievements', achievement.id);
          return setDoc(progressRef, {
            userId: currentUser.id,
            achievementId: achievement.id,
            currentValue: achievement.targetValue,
            completed: true,
            completedAt: serverTimestamp()
          }, { merge: true });
        });
        
        await Promise.all(batchPromises);
        
        showToast('Code redeemed! All items unlocked!', 'success');
      } catch (error) {
        console.error('Error redeeming code:', error);
        showToast('Failed to redeem code. Please try again.', 'info');
      }
    } else {
      showToast('Invalid code. Please check and try again.', 'info');
    }
  };

  // Toast Helper
  const showToast = (message: string, type: 'success' | 'info' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  // Memoized Filters
  const filteredGames = useMemo(() => {
    return games.filter(game => {
      const matchesSearch = game.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          game.category.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCategory = selectedCategory === 'All' || game.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [games, searchQuery, selectedCategory]);

  // Handlers
  const handleLogin = async () => {
    try {
      await signInWithGoogle();
      setShowAuthModal(false);
      showToast('Welcome back!');
    } catch (error) {
      console.error(error);
      showToast('Login failed', 'info');
    }
  };

  const handleLogout = async () => {
    await logOut();
    setActiveTab('home');
    showToast('Logged out');
  };

  const handleLikeGame = async (gameId: string) => {
    if (!currentUser) {
      setShowAuthModal(true);
      return;
    }

    const gameRef = doc(db, 'games', gameId);
    const game = games.find(g => g.id === gameId);
    if (!game) return;

    const isLiked = game.likes.includes(currentUser.id);
    
    // Optimistic Update
    setGames(prev => prev.map(g => 
      g.id === gameId 
        ? { ...g, likes: isLiked ? g.likes.filter(id => id !== currentUser.id) : [...g.likes, currentUser.id] }
        : g
    ));

    try {
      await updateDoc(gameRef, {
        likes: isLiked ? arrayRemove(currentUser.id) : arrayUnion(currentUser.id)
      });
      showToast(isLiked ? 'Unliked' : 'Liked!');
      
      // Create notification for creator
      if (!isLiked && game.creatorId !== currentUser.id) {
        await createNotification(game.creatorId, {
          type: 'like',
          senderId: currentUser.id,
          senderName: currentUser.name,
          senderAvatar: currentUser.avatar,
          gameId: game.id,
          gameTitle: game.title,
          text: `liked your game ${game.title}`
        });
      }
    } catch (error) {
      // Rollback on error
      setGames(prev => prev.map(g => 
        g.id === gameId 
          ? { ...g, likes: isLiked ? [...g.likes, currentUser.id] : g.likes.filter(id => id !== currentUser.id) }
          : g
      ));
      handleFirestoreError(error, OperationType.UPDATE, `games/${gameId}`);
    }
  };

  const handleVisitUser = async (userId: string) => {
    if (currentUser && userId === currentUser.id) {
      setActiveTab('profile');
      return;
    }
    try {
      const userDoc = await getDoc(doc(db, 'users', userId));
      if (userDoc.exists()) {
        setViewingUser(userDoc.data() as UserProfile);
        setActiveTab('user');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${userId}`);
    }
  };

  const handleFollowUser = async (userIdToFollow: string) => {
    if (!currentUser) {
      setShowAuthModal(true);
      return;
    }
    try {
      const isFollowing = currentUser.following?.includes(userIdToFollow);
      const isMutual = currentUser.followers?.includes(userIdToFollow);
      
      // Optimistic Update
      setCurrentUser(prev => {
        if (!prev) return prev;
        const newFollowing = isFollowing 
          ? (prev.following || []).filter(id => id !== userIdToFollow)
          : [...(prev.following || []), userIdToFollow];
        return { ...prev, following: newFollowing };
      });
      
      if (viewingUser && viewingUser.id === userIdToFollow) {
        setViewingUser(prev => {
          if (!prev) return prev;
          const newFollowers = isFollowing
            ? (prev.followers || []).filter(id => id !== currentUser.id)
            : [...(prev.followers || []), currentUser.id];
          return { ...prev, followers: newFollowers };
        });
      }

      // Update current user's following list
      await updateDoc(doc(db, 'users', currentUser.id), {
        following: isFollowing ? arrayRemove(userIdToFollow) : arrayUnion(userIdToFollow)
      });
      
      // Update target user's followers list
      await updateDoc(doc(db, 'users', userIdToFollow), {
        followers: isFollowing ? arrayRemove(currentUser.id) : arrayUnion(currentUser.id)
      });
      
      if (!isFollowing) {
        updateAchievementProgress('follow_10', 1);
        if (isMutual) {
          // Mutual follow - Friends!
          await createNotification(userIdToFollow, {
            type: 'system',
            senderId: currentUser.id,
            senderName: currentUser.name,
            senderAvatar: currentUser.avatar,
            text: 'and you are now friends!'
          });
          await createNotification(currentUser.id, {
            type: 'system',
            senderId: userIdToFollow,
            senderName: viewingUser?.name || 'Someone',
            senderAvatar: viewingUser?.avatar || '',
            text: 'and you are now friends!'
          });
        } else {
          await createNotification(userIdToFollow, {
            type: 'follow',
            senderId: currentUser.id,
            senderName: currentUser.name,
            senderAvatar: currentUser.avatar,
            text: 'started following you'
          });
        }
      }
      
      showToast(isFollowing ? 'Unfollowed' : 'Followed!', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users`);
    }
  };

  const handleDeleteGame = async (gameId: string) => {
    if (!currentUser) return;
    if (!window.confirm('Are you sure you want to delete this game?')) return;

    try {
      await deleteDoc(doc(db, 'games', gameId));
      await updateDoc(doc(db, 'users', currentUser.id), {
        publishedGames: arrayRemove(gameId)
      });
      setGames(prev => prev.filter(g => g.id !== gameId));
      showToast('Game deleted successfully', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `games/${gameId}`);
    }
  };

  const handleUpdateProfile = async (updates: Partial<UserProfile>) => {
    if (!currentUser) return;
    try {
      await updateDoc(doc(db, 'users', currentUser.id), updates);
      setCurrentUser(prev => prev ? { ...prev, ...updates } : null);
      showToast('Profile updated!', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${currentUser.id}`);
    }
  };

  const handleRateGame = async (gameId: string, ratingValue: number) => {
    if (!currentUser) {
      setShowAuthModal(true);
      return;
    }
    
    const game = games.find(g => g.id === gameId);
    if (!game) return;
    
    try {
      const newRatings = { ...(game.ratings || {}), [currentUser.id]: ratingValue };
      const ratingValues = Object.values(newRatings) as number[];
      const averageRating = ratingValues.reduce((a, b) => a + b, 0) / ratingValues.length;
      
      await updateDoc(doc(db, 'games', gameId), {
        [`ratings.${currentUser.id}`]: ratingValue,
        rating: Number(averageRating.toFixed(1))
      });
      
      // Send notification to game owner
      if (game.creatorId !== currentUser.id) {
        await createNotification(game.creatorId, {
          type: 'rating',
          senderId: currentUser.id,
          senderName: currentUser.name,
          senderAvatar: currentUser.avatar,
          gameId: game.id,
          gameTitle: game.title,
          text: `rated your game ${game.title} ${ratingValue} stars`
        });
      }
      
      showToast('Rating submitted!', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `games/${gameId}`);
    }
  };

  const handleShare = (game: Game) => {
    setSharingGame(game);
  };

  return (
    <div className="min-h-screen flex">
      {/* Sidebar */}
      <motion.aside 
        initial={false}
        animate={{ width: isSidebarOpen ? 280 : 80 }}
        className="fixed left-0 top-0 h-full glass-dark z-50 flex flex-col border-r border-white/10 overflow-hidden"
      >
        <div className="p-6 flex items-center gap-4">
          <div className="p-2 bg-indigo-600 rounded-xl shrink-0">
            <Gamepad2 className="w-6 h-6 text-white" />
          </div>
          {isSidebarOpen && (
            <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-xl font-bold text-white whitespace-nowrap">
              Scratchy
            </motion.span>
          )}
        </div>

        <nav className="flex-1 px-4 space-y-2 mt-4">
          <SidebarItem 
            icon={<Globe className="w-6 h-6" />} 
            label="Explore" 
            active={activeTab === 'home'} 
            isOpen={isSidebarOpen} 
            onClick={() => { setActiveTab('home'); setIsSidebarOpen(false); }}
          />
          <SidebarItem 
            icon={<Zap className="w-6 h-6" />} 
            label="Discover" 
            active={activeTab === 'discover'} 
            isOpen={isSidebarOpen} 
            onClick={() => { setActiveTab('discover'); setIsSidebarOpen(false); }}
          />
          <SidebarItem 
            icon={<Bell className="w-6 h-6" />} 
            label="Notifications" 
            active={activeTab === 'notifications'} 
            isOpen={isSidebarOpen} 
            badge={notifications.filter(n => !n.read).length}
            onClick={async () => { 
              setActiveTab('notifications'); 
              setIsSidebarOpen(false);
              if (currentUser && notifications.some(n => !n.read)) {
                const unread = notifications.filter(n => !n.read);
                for (const notif of unread) {
                  updateDoc(doc(db, 'users', currentUser.id, 'notifications', notif.id), { read: true });
                }
              }
            }}
          />
          <SidebarItem 
            icon={<Plus className="w-6 h-6" />} 
            label="Publish" 
            active={activeTab === 'publish'} 
            isOpen={isSidebarOpen} 
            onClick={() => {
              if (currentUser) setShowPublishModal(true);
              else setShowAuthModal(true);
              setIsSidebarOpen(false);
            }}
          />
          <SidebarItem 
            icon={<MessageSquare className="w-6 h-6" />} 
            label="Chat" 
            active={activeTab === 'chat'} 
            isOpen={isSidebarOpen} 
            badge={unreadMessagesCount}
            onClick={() => {
              if (currentUser) setActiveTab('chat');
              else setShowAuthModal(true);
              setIsSidebarOpen(false);
            }}
          />
          <SidebarItem 
            icon={<Trophy className="w-6 h-6" />} 
            label="Achievements" 
            active={activeTab === 'achievements'} 
            isOpen={isSidebarOpen} 
            onClick={() => {
              setActiveTab('achievements');
              setIsSidebarOpen(false);
            }}
          />
          <SidebarItem 
            icon={<Search className="w-6 h-6" />} 
            label="Search Users" 
            active={activeTab === 'search-users'} 
            isOpen={isSidebarOpen} 
            onClick={() => {
              setActiveTab('search-users');
              setIsSidebarOpen(false);
            }}
          />
          <SidebarItem 
            icon={<User className="w-6 h-6" />} 
            label="Profile" 
            active={activeTab === 'profile'} 
            isOpen={isSidebarOpen} 
            onClick={() => {
              if (currentUser) setActiveTab('profile');
              else setShowAuthModal(true);
              setIsSidebarOpen(false);
            }}
          />
          <SidebarItem 
            icon={<Settings className="w-6 h-6" />} 
            label="Settings" 
            active={activeTab === 'settings'} 
            isOpen={isSidebarOpen} 
            onClick={() => { setActiveTab('settings'); setIsSidebarOpen(false); }}
          />
        </nav>

        <div className="p-4 border-t border-white/10 mt-auto">
          {isAuthLoading ? (
            <div className="flex justify-center p-3">
              <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : currentUser ? (
            <div className={`flex items-center gap-3 ${isSidebarOpen ? 'p-2' : 'justify-center'}`}>
              <button 
                onClick={() => setActiveTab('profile')}
                className="relative group"
              >
                <ProfileAvatar user={currentUser} size="sm" />
              </button>
              {isSidebarOpen && (
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-white truncate">{currentUser.name}</p>
                  <button onClick={handleLogout} className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1">
                    <LogOut className="w-3 h-3" /> Logout
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button 
              onClick={() => setShowAuthModal(true)}
              className={`w-full flex items-center gap-3 p-3 rounded-xl hover:bg-white/10 text-indigo-300 transition-colors ${!isSidebarOpen && 'justify-center'}`}
            >
              <User className="w-6 h-6" />
              {isSidebarOpen && <span className="font-bold">Sign In</span>}
            </button>
          )}
        </div>

        <button 
          onClick={() => setIsSidebarOpen(!isSidebarOpen)}
          className="absolute top-8 right-[-12px] p-2 bg-indigo-600 rounded-full text-white shadow-lg hover:scale-110 transition-transform z-50"
        >
          {isSidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>
      </motion.aside>

      {/* Main Content Area */}
      <div className={`flex-1 transition-all duration-300 ${isSidebarOpen ? 'ml-[280px]' : 'ml-[80px]'}`}>
        {activeTab === 'home' && (
          <div className="p-4 md:p-8">
            {/* Header */}
            <header className="max-w-7xl mx-auto mb-12">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div>
                  <h1 className="text-4xl font-bold tracking-tight text-white">Community Hub</h1>
                  <p className="text-indigo-200/70 font-medium">Discover and share amazing Scratch creations</p>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="relative w-full sm:w-80">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-indigo-300/50" />
                    <input 
                      type="text"
                      placeholder="Search games..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-12 pr-4 py-3 glass rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all placeholder:text-indigo-300/30"
                    />
                  </div>
                  <button 
                    onClick={() => currentUser ? setShowPublishModal(true) : setShowAuthModal(true)}
                    className="flex items-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-bold transition-all shadow-lg shadow-indigo-500/20 active:scale-95"
                  >
                    <Plus className="w-5 h-5" />
                    Publish Game
                  </button>
                </div>
              </div>

              {/* Categories */}
              <div className="flex items-center gap-2 mt-8 overflow-x-auto pb-2 no-scrollbar">
                <Filter className="w-5 h-5 text-indigo-300/50 mr-2 flex-shrink-0" />
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-5 py-2 rounded-xl font-semibold transition-all whitespace-nowrap ${
                      selectedCategory === cat 
                        ? 'bg-white text-indigo-900 shadow-xl' 
                        : 'glass text-indigo-100 hover:bg-white/10'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </header>

            {/* Games Grid */}
            <main className="max-w-7xl mx-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
                <AnimatePresence mode="popLayout">
                  {filteredGames.map((game, index) => (
                    <GameCard 
                      key={game.id} 
                      game={game} 
                      index={index} 
                      onClick={() => setSelectedGameId(game.id)} 
                      onVisitUser={handleVisitUser}
                      onDelete={handleDeleteGame}
                      onShare={handleShare}
                      isOwner={currentUser?.id === game.creatorId}
                    />
                  ))}
                </AnimatePresence>
              </div>
            </main>
          </div>
        )}

        {activeTab === 'achievements' && (
          <AchievementsView 
            achievements={ACHIEVEMENTS} 
            userAchievements={userAchievements} 
            currentUser={currentUser} 
          />
        )}

        {activeTab === 'profile' && currentUser && (
          <ProfileView 
            user={currentUser} 
            games={games.filter(g => g.creatorId === currentUser.id)} 
            onGameClick={(game) => setSelectedGameId(game.id)}
            isOwnProfile={true}
            onUpdateProfile={async (updates) => {
              try {
                await updateDoc(doc(db, 'users', currentUser.id), updates);
                setCurrentUser({ ...currentUser, ...updates });
                showToast('Profile updated!', 'success');
              } catch (error) {
                handleFirestoreError(error, OperationType.UPDATE, `users/${currentUser.id}`);
              }
            }}
            onVisitUser={handleVisitUser}
            showToast={showToast}
            currentUser={currentUser}
            onDeleteGame={handleDeleteGame}
            onCustomize={() => setShowCustomizationModal(true)}
            onShareAccount={(user) => {
              const url = `${window.location.origin}/?user=${user.id}`;
              setShowQRModal({ url, title: `Share ${user.name}'s Profile` });
            }}
          />
        )}

        {activeTab === 'user' && viewingUser && (
          <ProfileView 
            user={viewingUser} 
            games={games.filter(g => g.creatorId === viewingUser.id)} 
            onGameClick={(game) => setSelectedGameId(game.id)}
            isOwnProfile={false}
            onVisitUser={handleVisitUser}
            showToast={showToast}
            currentUser={currentUser}
            onFollow={handleFollowUser}
            onShareAccount={(user) => {
              const url = `${window.location.origin}/?user=${user.id}`;
              setShowQRModal({ url, title: `Share ${user.name}'s Profile` });
            }}
          />
        )}

        {activeTab === 'settings' && currentUser && (
          <SettingsView 
            user={currentUser} 
            onUpdateProfile={handleUpdateProfile}
            onRedeemCode={handleRedeemCode}
          />
        )}

        {activeTab === 'notifications' && (
          <NotificationsView 
            notifications={notifications} 
            onMarkAsRead={async (id) => {
              if (!currentUser) return;
              await updateDoc(doc(db, 'users', currentUser.id, 'notifications', id), { read: true });
            }}
          />
        )}

        {activeTab === 'search-users' && (
          <UserSearchView 
            searchQuery={userSearchQuery}
            setSearchQuery={setUserSearchQuery}
            results={userSearchResults}
            isSearching={isSearchingUsers}
            onVisitUser={handleVisitUser}
          />
        )}

        {activeTab === 'chat' && currentUser && (
          <ChatView 
            currentUser={currentUser} 
            showToast={showToast} 
            onVisitUser={handleVisitUser}
            onUpdateAchievement={updateAchievementProgress}
          />
        )}

        {activeTab === 'discover' && (
          <DiscoverView 
            games={games} 
            onLike={handleLikeGame} 
            onVisitUser={handleVisitUser} 
            currentUser={currentUser}
            onRate={handleRateGame}
            onPlay={(id) => setSelectedGameId(id)}
            onDelete={handleDeleteGame}
            onShare={handleShare}
          />
        )}
      </div>

      {/* Game Player Modal */}
      <AnimatePresence>
        {selectedGame && (
          <GameModal 
            game={selectedGame} 
            playerType={playerType}
            setPlayerType={setPlayerType}
            onClose={() => setSelectedGameId(null)}
            commentText={commentText}
            setCommentText={setCommentText}
            currentUser={currentUser}
            onLike={handleLikeGame}
            onShare={handleShare}
            onRate={handleRateGame}
            onDelete={handleDeleteGame}
          />
        )}
      </AnimatePresence>

      {/* Customization Modal */}
      <AnimatePresence>
        {showCustomizationModal && currentUser && (
          <CustomizationModal 
            user={currentUser} 
            onUpdate={handleUpdateProfile} 
            onClose={() => setShowCustomizationModal(false)} 
          />
        )}
      </AnimatePresence>

      {/* QR Code Modal */}
      <AnimatePresence>
        {showQRModal && (
          <Modal onClose={() => setShowQRModal(null)} title={showQRModal.title}>
            <div className="flex flex-col items-center justify-center p-8 space-y-6">
              <div className="p-6 bg-white rounded-3xl shadow-2xl">
                <QRCodeCanvas 
                  value={showQRModal.url} 
                  size={256}
                  level="H"
                  includeMargin={true}
                />
              </div>
              <div className="text-center space-y-2">
                <p className="text-indigo-200/60 font-medium">Scan this code to visit the profile</p>
                <div className="px-4 py-2 glass rounded-xl text-xs font-mono text-indigo-300 break-all max-w-xs">
                  {showQRModal.url}
                </div>
              </div>
              <button 
                onClick={() => {
                  navigator.clipboard.writeText(showQRModal.url);
                  showToast('Link copied to clipboard!', 'info');
                }}
                className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-bold shadow-lg transition-all flex items-center justify-center gap-2"
              >
                <LinkIcon className="w-5 h-5" /> Copy Link
              </button>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* Auth Modal */}
      <AnimatePresence>
        {showAuthModal && (
          <Modal onClose={() => setShowAuthModal(false)} title="Join the Community">
            <div className="p-8 text-center">
              <div className="w-20 h-20 bg-indigo-600/20 rounded-full flex items-center justify-center mx-auto mb-6">
                <Globe className="w-10 h-10 text-indigo-500" />
              </div>
              <h3 className="text-2xl font-bold text-white mb-2">Welcome to Scratchy</h3>
              <p className="text-indigo-200/60 mb-8">Sign in with Google to join our massive community!</p>
              
              <button 
                onClick={handleLogin}
                className="w-full py-4 bg-white text-indigo-900 rounded-xl font-bold shadow-lg transition-all flex items-center justify-center gap-3 hover:bg-indigo-50"
              >
                <img src="https://www.google.com/favicon.ico" className="w-5 h-5" alt="" />
                Sign in with Google
              </button>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* Publish Modal */}
      <AnimatePresence>
        {showPublishModal && (
          <PublishModal 
            currentUser={currentUser}
            onClose={() => setShowPublishModal(false)}
            showToast={showToast}
            onUpdateAchievement={updateAchievementProgress}
          />
        )}
      </AnimatePresence>

      {/* Share Modal */}
      <AnimatePresence>
        {sharingGame && currentUser && (
          <ShareModal
            game={sharingGame}
            currentUser={currentUser}
            onClose={() => setSharingGame(null)}
            showToast={showToast}
          />
        )}
      </AnimatePresence>

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 50, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, y: 50, x: '-50%' }}
            className="fixed bottom-8 left-1/2 z-[200] px-6 py-3 glass rounded-2xl shadow-2xl flex items-center gap-3 border border-white/20"
          >
            {toast.type === 'success' ? <Star className="w-5 h-5 text-yellow-400 fill-current" /> : <LinkIcon className="w-5 h-5 text-indigo-400" />}
            <span className="text-white font-bold">{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {currentUser && !currentUser.hasCompletedOnboarding && (
          <OnboardingModal 
            user={currentUser} 
            onComplete={async (data) => {
              await handleUpdateProfile(data);
              showToast('Welcome aboard!', 'success');
            }} 
          />
        )}
      </AnimatePresence>
    </div>
  );
}

interface PublishModalProps {
  currentUser: UserProfile | null;
  onClose: () => void;
  showToast: (message: string, type: 'success' | 'info') => void;
  onUpdateAchievement: (id: string, val: number) => Promise<void>;
}

function ShareModal({ game, currentUser, onClose, showToast }: { game: Game, currentUser: UserProfile, onClose: () => void, showToast: (msg: string, type?: 'success' | 'info') => void }) {
  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentUser.following || currentUser.following.length === 0) {
      setFriends([]);
      setLoading(false);
      return;
    }
    
    const q = query(collection(db, 'users'), where('id', 'in', currentUser.following.slice(0, 10)));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const users = snapshot.docs.map(doc => doc.data() as UserProfile);
      const mutuals = users.filter(u => u.following?.includes(currentUser.id));
      setFriends(mutuals);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching friends", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [currentUser.following, currentUser.id]);

  const handleCopyLink = () => {
    const url = `${window.location.origin}/?game=${game.id}`;
    navigator.clipboard.writeText(url).then(() => {
      showToast('Link copied to clipboard!', 'success');
    });
  };

  const handleSendToFriend = async (friend: UserProfile) => {
    const chatId = [currentUser.id, friend.id].sort().join('_');
    const gameUrl = `${window.location.origin}/?game=${game.id}`;
    const messageData = {
      senderId: currentUser.id,
      receiverId: friend.id,
      text: `Check out this game: ${game.title}\n${gameUrl}`,
      timestamp: serverTimestamp(),
      read: false
    };

    try {
      await addDoc(collection(db, 'chats', chatId, 'messages'), messageData);
      await createNotification(friend.id, {
        type: 'message',
        senderId: currentUser.id,
        senderName: currentUser.name,
        senderAvatar: currentUser.avatar,
        text: `shared a game with you: ${game.title}`
      });
      showToast(`Shared with ${friend.name}!`, 'success');
    } catch (error) {
      console.error(error);
      showToast('Failed to send message', 'info');
    }
  };

  return (
    <Modal onClose={onClose} title="Share Game">
      <div className="p-6 space-y-6">
        <div className="flex items-center gap-4 p-4 glass rounded-2xl">
          <img src={game.thumbnail} alt={game.title} className="w-20 h-15 object-cover rounded-lg" />
          <div>
            <h3 className="font-bold text-white">{game.title}</h3>
            <p className="text-sm text-indigo-300">by {game.creatorName}</p>
          </div>
        </div>

        <button 
          onClick={handleCopyLink}
          className="w-full p-4 glass hover:bg-white/10 rounded-2xl flex items-center justify-between transition-all group"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center text-indigo-400 group-hover:scale-110 transition-transform">
              <LinkIcon className="w-5 h-5" />
            </div>
            <span className="font-bold text-white">Copy Game Link</span>
          </div>
          <ChevronRight className="w-5 h-5 text-indigo-400" />
        </button>

        <div className="space-y-4">
          <h4 className="text-sm font-bold text-indigo-300 uppercase tracking-wider">Send to Friends</h4>
          {loading ? (
            <div className="flex justify-center p-8">
              <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : friends.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 max-h-60 overflow-y-auto custom-scrollbar pr-2">
              {friends.map(friend => (
                <div key={friend.id} className="flex items-center justify-between p-3 glass rounded-xl hover:bg-white/5 transition-all">
                  <div className="flex items-center gap-3">
                    <ProfileAvatar user={friend} size="sm" />
                    <span className="font-medium text-white">{friend.name}</span>
                  </div>
                  <button 
                    onClick={() => handleSendToFriend(friend)}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-lg transition-all"
                  >
                    Send
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center p-8 glass rounded-2xl">
              <p className="text-indigo-300 text-sm">No friends found. Follow users who follow you back to chat and share!</p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function PublishModal({ currentUser, onClose, showToast, onUpdateAchievement }: PublishModalProps) {
  const [images, setImages] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [urlInput, setUrlInput] = useState('');

  const handlePublishGame = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!currentUser) return;

    const formData = new FormData(e.currentTarget);
    const scratchUrl = formData.get('url') as string;
    const projectId = scratchUrl.split('/').filter(Boolean).pop() || '';
    
    const newGameData = {
      scratchId: projectId,
      title: formData.get('title') as string,
      creatorId: currentUser.id,
      creatorName: currentUser.name,
      creatorAvatar: currentUser.avatar,
      thumbnail: `https://cdn2.scratch.mit.edu/get_image/project/${projectId}_480x360.png`,
      images: images,
      description: formData.get('description') as string,
      category: formData.get('category') as string,
      rating: 0,
      ratings: {},
      likes: [],
      timestamp: serverTimestamp()
    };

    try {
      const docRef = await addDoc(collection(db, 'games'), newGameData);
      await updateDoc(doc(db, 'users', currentUser.id), {
        publishedGames: arrayUnion(docRef.id)
      });
      
      // Update Achievements
      await onUpdateAchievement('pub_1', 1);
      await onUpdateAchievement('pub_5', 1);
      await onUpdateAchievement('pub_10', 1);

      onClose();
      showToast('Game published successfully!', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'games');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    await processFiles(files);
    e.target.value = '';
  };

  const processFiles = async (files: File[]) => {
    showToast('Processing images...', 'info');
    try {
      const newImages = await Promise.all(
        files.filter(f => f.type.startsWith('image/')).map(f => compressImage(f, 1200, 800))
      );
      setImages(prev => [...prev, ...newImages]);
      if (newImages.length > 0) showToast('Images added!', 'success');
    } catch (error) {
      console.error(error);
      showToast('Failed to process some images', 'info');
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files) as File[];
    await processFiles(files);
  };

  const handleAddUrl = () => {
    if (urlInput.trim()) {
      setImages(prev => [...prev, urlInput.trim()]);
      setUrlInput('');
    }
  };

  return (
    <Modal onClose={onClose} title="Publish New Game">
      <form onSubmit={handlePublishGame} className="p-8 space-y-6 max-h-[80vh] overflow-y-auto custom-scrollbar">
        <div className="space-y-2">
          <label className="text-sm font-bold text-indigo-300 uppercase">Scratch Project URL</label>
          <div className="relative">
            <LinkIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-indigo-500" />
            <input name="url" required placeholder="https://scratch.mit.edu/projects/..." className="w-full pl-12 p-4 glass rounded-xl outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-sm font-bold text-indigo-300 uppercase">Game Title</label>
            <input name="title" required placeholder="My Awesome Game" className="w-full p-4 glass rounded-xl outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-bold text-indigo-300 uppercase">Category</label>
            <select name="category" className="w-full p-4 glass rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 appearance-none">
              {CATEGORIES.filter(c => c !== 'All').map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
        
        <div className="space-y-2">
          <label className="text-sm font-bold text-indigo-300 uppercase">Description</label>
          <textarea name="description" required placeholder="Tell us about your game..." className="w-full p-4 glass rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 resize-none" rows={3} />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-bold text-indigo-300 uppercase">Additional Images</label>
          
          {/* Drag & Drop Area */}
          <div 
            className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${isDragging ? 'border-indigo-400 bg-indigo-500/10' : 'border-white/20 hover:border-white/40'}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <ImageIcon className="w-8 h-8 text-indigo-400 mx-auto mb-2" />
            <p className="text-sm text-indigo-200 mb-4">Drag and drop images here, or</p>
            <label className="px-4 py-2 bg-white/10 hover:bg-white/20 rounded-lg cursor-pointer text-sm font-bold transition-colors">
              Browse Files
              <input type="file" multiple accept="image/*" className="hidden" onChange={handleFileChange} />
            </label>
          </div>

          {/* URL Input */}
          <div className="flex gap-2 mt-4">
            <input 
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Or paste an image URL..." 
              className="flex-1 p-3 glass rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 text-sm" 
            />
            <button 
              type="button"
              onClick={handleAddUrl}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-xl font-bold text-sm transition-colors"
            >
              Add URL
            </button>
          </div>

          {/* Image Previews */}
          {images.length > 0 && (
            <div className="flex gap-2 overflow-x-auto py-2 no-scrollbar mt-4">
              {images.map((img, i) => (
                <div key={i} className="relative shrink-0 w-24 h-24 rounded-lg overflow-hidden group">
                  <img src={img} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                  <button 
                    type="button"
                    onClick={() => setImages(images.filter((_, index) => index !== i))}
                    className="absolute top-1 right-1 p-1 bg-red-500/80 hover:bg-red-500 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3 text-white" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <button type="submit" className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold shadow-lg transition-all mt-4">
          Publish to Community
        </button>
      </form>
    </Modal>
  );
}

// --- Sub-Components ---

function SidebarItem({ icon, label, active, isOpen, onClick, badge }: { icon: React.ReactNode, label: string, active: boolean, isOpen: boolean, onClick: () => void, badge?: number }) {
  return (
    <button 
      onClick={onClick}
      className={`w-full flex items-center gap-4 p-3 rounded-xl transition-all relative group ${
        active ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/20' : 'text-indigo-300/60 hover:bg-white/5 hover:text-white'
      }`}
    >
      <div className="shrink-0 relative">
        {icon}
        {badge !== undefined && badge > 0 && (
          <div className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center border-2 border-[#0a0a0a] animate-pulse">
            {badge > 99 ? '99+' : badge}
          </div>
        )}
      </div>
      {isOpen && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="font-bold whitespace-nowrap">{label}</motion.span>}
      {!isOpen && active && <div className="absolute left-0 w-1 h-6 bg-white rounded-r-full" />}
      {!isOpen && (
        <div className="absolute left-full ml-4 px-2 py-1 bg-indigo-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-[100]">
          {label}
        </div>
      )}
    </button>
  );
}

const CreatorAvatar: React.FC<{ userId: string, initialAvatar: string, initialName: string, size?: 'sm' | 'md' | 'lg' }> = ({ userId, initialAvatar, initialName, size = 'sm' }) => {
  const [creator, setCreator] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchCreator = async () => {
      try {
        const docRef = doc(db, 'users', userId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          setCreator(docSnap.data() as UserProfile);
        }
      } catch (error) {
        console.error('Error fetching creator:', error);
      } finally {
        setLoading(false);
      }
    };
    fetchCreator();
  }, [userId]);

  const avatarUrl = creator?.avatar || initialAvatar;
  const frame = FRAMES.find(f => f.id === creator?.selectedFrameId);
  const badgeId = creator?.selectedBadgeIds?.[0];
  const badge = BADGES.find(b => b.id === badgeId);

  const sizeClasses = size === 'sm' ? 'w-6 h-6' : size === 'md' ? 'w-10 h-10' : 'w-16 h-16';
  const frameSizeClasses = size === 'sm' ? 'p-0.5' : size === 'md' ? 'p-1' : 'p-1.5';
  const badgeSizeClasses = size === 'sm' ? 'w-2 h-2' : size === 'md' ? 'w-3.5 h-3.5' : 'w-5 h-5';

  return (
    <div className="relative flex items-center gap-2">
      <div className={`relative ${frameSizeClasses} rounded-full`} style={{ background: frame?.image || 'transparent' }}>
        <div className={`${sizeClasses} rounded-full overflow-hidden border border-white/10 bg-indigo-900/50`}>
          <img src={avatarUrl} alt={initialName} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
        </div>
        {badge && (
          <div className={`absolute -bottom-0.5 -right-0.5 ${badgeSizeClasses} rounded-full flex items-center justify-center shadow-lg z-10`}>
            <BadgeIcon badgeId={badge.id} size="sm" />
          </div>
        )}
      </div>
      {size === 'sm' && <span className="text-xs text-indigo-300/60 font-medium">{creator?.name || initialName}</span>}
    </div>
  );
};

interface GameCardProps {
  game: Game;
  index: number;
  onClick: () => void;
  onVisitUser?: (id: string) => void;
  onDelete?: (id: string) => void;
  onShare?: (game: Game) => void;
  isOwner?: boolean;
}

const GameCard: React.FC<GameCardProps> = ({ game, index, onClick, onVisitUser, onDelete, onShare, isOwner }) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ delay: index * 0.05 }}
      onClick={onClick}
      className="group relative glass rounded-3xl overflow-hidden cursor-pointer game-card-hover"
    >
      <div className="aspect-[4/3] relative overflow-hidden">
        <img src={game.thumbnail} alt={game.title} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110" referrerPolicy="no-referrer" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center">
          <div className="p-4 bg-white/20 backdrop-blur-md rounded-full transform translate-y-4 group-hover:translate-y-0 transition-transform duration-300">
            <Play className="w-8 h-8 text-white fill-current" />
          </div>
        </div>
        
        {/* Top Right Actions */}
        <div className="absolute top-4 right-4 flex items-center gap-2">
          <div className="px-3 py-1 glass rounded-full flex items-center gap-1">
            <Star className="w-3 h-3 text-yellow-400 fill-current" />
            <span className="text-xs font-bold">{game.rating}</span>
          </div>
          
          <div className="relative" ref={menuRef}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsMenuOpen(!isMenuOpen);
              }}
              className="p-2 glass rounded-full text-white hover:bg-white/20 transition-colors"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            <AnimatePresence>
              {isMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -10 }}
                  className="absolute right-0 mt-2 w-48 glass-dark rounded-2xl overflow-hidden shadow-2xl z-50 border border-white/10"
                >
                  <div className="p-2 space-y-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onShare) onShare(game);
                        setIsMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/10 rounded-xl transition-colors text-sm font-medium text-white"
                    >
                      <Share2 className="w-4 h-4 text-indigo-400" /> Share
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        // Mock report functionality
                        alert('Game reported. Our moderators will review it.');
                        setIsMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/10 rounded-xl transition-colors text-sm font-medium text-white"
                    >
                      <Flag className="w-4 h-4 text-yellow-400" /> Report
                    </button>
                    {isOwner && onDelete && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(game.id);
                          setIsMenuOpen(false);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-red-500/20 rounded-xl transition-colors text-sm font-medium text-red-400"
                      >
                        <Trash2 className="w-4 h-4" /> Remove
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {game.likes.length > 10 && !isOwner && (
          <div className="absolute top-4 left-4 px-3 py-1 bg-orange-500 rounded-full flex items-center gap-1 shadow-lg">
            <TrendingUp className="w-3 h-3 text-white" />
            <span className="text-[10px] font-bold text-white uppercase tracking-wider">Trending</span>
          </div>
        )}
      </div>
      
      <div className="p-6">
        <h3 className="text-xl font-bold text-white group-hover:text-indigo-300 transition-colors mb-2">{game.title}</h3>
        <p className="text-indigo-200/60 text-sm line-clamp-2 mb-4">{game.description}</p>
        <div className="flex items-center justify-between">
          <div 
            className="flex items-center gap-2 hover:text-indigo-400 transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              if (onVisitUser) onVisitUser(game.creatorId);
            }}
          >
            <CreatorAvatar userId={game.creatorId} initialAvatar={game.creatorAvatar} initialName={game.creatorName} size="sm" />
          </div>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1 text-xs text-indigo-400"><Heart className="w-3 h-3" /> {game.likes.length}</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

interface GameModalProps {
  game: Game;
  playerType: 'scratch' | 'turbowarp';
  setPlayerType: (type: 'scratch' | 'turbowarp') => void;
  onClose: () => void;
  commentText: string;
  setCommentText: (text: string) => void;
  currentUser: UserProfile | null;
  onLike: (id: string) => void;
  onShare: (game: Game) => void;
  onRate: (id: string, rating: number) => void;
  onDelete?: (id: string) => void;
}

function GameModal({ 
  game, playerType, setPlayerType, onClose, commentText, 
  setCommentText, currentUser, onLike, onShare, onRate, onDelete
}: GameModalProps) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [activeImage, setActiveImage] = useState(game.thumbnail);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'games', game.id, 'comments'), orderBy('timestamp', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setComments(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Comment)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `games/${game.id}/comments`);
    });
    return () => unsubscribe();
  }, [game.id]);

  const handleAddCommentInternal = async () => {
    if (!currentUser || !commentText.trim()) return;
    try {
      await addDoc(collection(db, 'games', game.id, 'comments'), {
        userId: currentUser.id,
        userName: currentUser.name,
        userAvatar: currentUser.avatar,
        text: commentText,
        timestamp: serverTimestamp()
      });
      
      // Create notification for game creator
      if (game.creatorId !== currentUser.id) {
        await createNotification(game.creatorId, {
          type: 'comment',
          senderId: currentUser.id,
          senderName: currentUser.name,
          senderAvatar: currentUser.avatar,
          gameId: game.id,
          gameTitle: game.title,
          text: `commented on your game ${game.title}`
        });
      }
      
      setCommentText('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `games/${game.id}/comments`);
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[60] flex items-center justify-center p-4 md:p-8 glass-dark">
      <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }} className="w-full max-w-7xl h-full max-h-[90vh] glass rounded-[2.5rem] overflow-hidden shadow-2xl flex flex-col">
        {/* Modal Header */}
        <div className="p-6 flex items-center justify-between border-b border-white/5 shrink-0">
          <div className="flex items-center gap-4">
            <button onClick={onClose} className="p-3 hover:bg-white/10 rounded-2xl transition-colors group">
              <ChevronLeft className="w-6 h-6 text-white group-hover:-translate-x-1 transition-transform" />
            </button>
            <div className="flex items-center gap-3">
              <CreatorAvatar userId={game.creatorId} initialAvatar={game.creatorAvatar} initialName={game.creatorName} size="md" />
              <div>
                <h2 className="text-2xl font-bold text-white">{game.title}</h2>
                <p className="text-sm text-indigo-300/60">by {game.creatorName} • {game.category}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 p-1 glass rounded-2xl">
              <button onClick={() => setPlayerType('scratch')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${playerType === 'scratch' ? 'bg-indigo-600 text-white' : 'text-indigo-200/50'}`}>Official</button>
              <button onClick={() => setPlayerType('turbowarp')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${playerType === 'turbowarp' ? 'bg-indigo-600 text-white' : 'text-indigo-200/50'}`}>TurboWarp</button>
            </div>
            <button 
              onClick={() => onLike(game.id)}
              className="p-3 glass rounded-2xl hover:bg-white/10 text-white"
            >
              <Heart className={`w-5 h-5 ${currentUser && game.likes.includes(currentUser.id) ? 'text-red-500 fill-current' : ''}`} />
            </button>
            <button 
              onClick={() => onShare(game)}
              className="p-3 glass rounded-2xl hover:bg-white/10 text-white"
            >
              <Share2 className="w-5 h-5" />
            </button>

            <div className="relative" ref={menuRef}>
              <button 
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className="p-3 glass rounded-2xl hover:bg-white/10 text-white"
              >
                <MoreVertical className="w-5 h-5" />
              </button>

              <AnimatePresence>
                {isMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 10 }}
                    className="absolute right-0 mt-2 w-48 glass-dark rounded-2xl overflow-hidden shadow-2xl z-50 border border-white/10"
                  >
                    <div className="p-2 space-y-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          alert('Game reported. Our moderators will review it.');
                          setIsMenuOpen(false);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/10 rounded-xl transition-colors text-sm font-medium text-white"
                      >
                        <Flag className="w-4 h-4 text-yellow-400" /> Report
                      </button>
                      {currentUser?.id === game.creatorId && onDelete && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete(game.id);
                            setIsMenuOpen(false);
                            onClose();
                          }}
                          className="w-full flex items-center gap-3 px-4 py-3 hover:bg-red-500/20 rounded-xl transition-colors text-sm font-medium text-red-400"
                        >
                          <Trash2 className="w-4 h-4" /> Remove
                        </button>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto no-scrollbar">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 p-8">
            {/* Left: Player and Description */}
            <div className="lg:col-span-2 space-y-8">
              <div className="aspect-video bg-black rounded-3xl overflow-hidden shadow-2xl border border-white/10">
                <iframe
                  src={playerType === 'scratch' ? `https://scratch.mit.edu/projects/${getScratchId(game)}/embed` : `https://turbowarp.org/${getScratchId(game)}/embed?interpolate&hq`}
                  allowtransparency="true" width="100%" height="100%" frameBorder="0" scrolling="no" allowFullScreen className="w-full h-full"
                />
              </div>

              {/* Multiple Images Gallery */}
              {game.images && game.images.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-xl font-bold text-white flex items-center gap-2"><ImageIcon className="w-5 h-5 text-indigo-400" /> Gallery</h3>
                  <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                    {[game.thumbnail, ...game.images].map((img, i) => (
                      <button 
                        key={i} 
                        onClick={() => setActiveImage(img)}
                        className={`shrink-0 w-32 aspect-video rounded-xl overflow-hidden border-2 transition-all ${activeImage === img ? 'border-indigo-500 scale-105' : 'border-transparent opacity-60 hover:opacity-100'}`}
                      >
                        <img src={img} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                      </button>
                    ))}
                  </div>
                  {activeImage !== game.thumbnail && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="aspect-video rounded-3xl overflow-hidden border border-white/10">
                      <img src={activeImage} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                    </motion.div>
                  )}
                </div>
              )}
              
              <div className="glass p-8 rounded-3xl">
                <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2"><Info className="w-5 h-5 text-indigo-400" /> About Game</h3>
                <p className="text-indigo-100/70 leading-relaxed text-lg">{game.description}</p>
                <div className="flex gap-4 mt-8">
                  <div className="flex-1 p-4 glass rounded-2xl text-center">
                    <p className="text-xs font-bold text-indigo-400 uppercase mb-1">Rating</p>
                    <div className="flex items-center justify-center gap-1 mb-1">
                      {[1, 2, 3, 4, 5].map(star => (
                        <button 
                          key={star}
                          onClick={() => onRate(game.id, star)}
                          className={`hover:scale-110 transition-transform ${
                            (game.ratings && currentUser && game.ratings[currentUser.id] >= star) 
                              ? 'text-yellow-400' 
                              : 'text-indigo-300/30 hover:text-yellow-400/50'
                          }`}
                        >
                          <Star className={`w-6 h-6 ${game.rating >= star ? 'fill-current text-yellow-400' : ''}`} />
                        </button>
                      ))}
                    </div>
                    <p className="text-sm font-bold text-white">{game.rating.toFixed(1)} / 5.0</p>
                  </div>
                  <div className="flex-1 p-4 glass rounded-2xl text-center cursor-pointer hover:bg-white/5 transition-colors" onClick={() => onLike(game.id)}>
                    <p className="text-xs font-bold text-indigo-400 uppercase mb-1">Likes</p>
                    <p className="text-2xl font-bold text-white flex items-center justify-center gap-2"><Heart className={`w-5 h-5 ${currentUser && game.likes.includes(currentUser.id) ? 'text-red-500 fill-current' : 'text-red-500'}`} /> {game.likes.length}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Comments Section */}
            <div className="space-y-6 flex flex-col h-full">
              <div className="glass p-6 rounded-3xl flex-1 flex flex-col min-h-[400px]">
                <h3 className="text-xl font-bold text-white mb-6 flex items-center gap-2"><MessageSquare className="w-5 h-5 text-indigo-400" /> Comments ({comments.length})</h3>
                
                <div className="flex-1 overflow-y-auto space-y-4 mb-6 pr-2 custom-scrollbar">
                  {comments.length > 0 ? (
                    comments.map((c: any) => (
                      <div key={c.id} className="p-4 glass rounded-2xl">
                        <div className="flex items-center gap-2 mb-2">
                          <CreatorAvatar userId={c.userId} initialAvatar={c.userAvatar} initialName={c.userName} size="sm" />
                          <span className="text-sm font-bold text-white">{c.userName}</span>
                          <span className="text-[10px] text-indigo-300/40 ml-auto">
                            {c.timestamp?.toDate ? c.timestamp.toDate().toLocaleDateString() : 'Just now'}
                          </span>
                        </div>
                        <p className="text-sm text-indigo-100/70">{c.text}</p>
                      </div>
                    ))
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full opacity-30">
                      <MessageSquare className="w-12 h-12 mb-2" />
                      <p>No comments yet</p>
                    </div>
                  )}
                </div>

                <div className="relative">
                  <textarea 
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={currentUser ? "Add a comment..." : "Sign in to comment"}
                    disabled={!currentUser}
                    className="w-full p-4 glass rounded-2xl outline-none focus:ring-2 focus:ring-indigo-500 resize-none pr-12"
                    rows={2}
                  />
                  <button 
                    onClick={handleAddCommentInternal}
                    disabled={!currentUser || !commentText.trim()}
                    className="absolute right-3 bottom-3 p-2 bg-indigo-600 rounded-xl text-white disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

interface ModalProps {
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

function Modal({ onClose, title, children }: ModalProps) {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100] flex items-center justify-center p-4 glass-dark">
      <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }} className="w-full max-w-xl glass rounded-[2.5rem] overflow-hidden shadow-2xl">
        <div className="p-6 flex items-center justify-between border-b border-white/5">
          <h2 className="text-xl font-bold text-white">{title}</h2>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-xl text-white"><X className="w-6 h-6" /></button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  );
}

interface ImageCropperModalProps {
  imageSrc: string;
  aspectRatio: number;
  onCropComplete: (croppedAreaPixels: any) => void;
  onClose: () => void;
  onSave: () => void;
}

function ImageCropperModal({ imageSrc, aspectRatio, onCropComplete, onClose, onSave }: ImageCropperModalProps) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);

  return (
    <Modal onClose={onClose} title="Crop Image">
      <div className="p-6">
        <div className="relative w-full h-64 bg-black rounded-xl overflow-hidden mb-6">
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            aspect={aspectRatio}
            onCropChange={setCrop}
            onCropComplete={(_, croppedAreaPixels) => onCropComplete(croppedAreaPixels)}
            onZoomChange={setZoom}
          />
        </div>
        <div className="flex items-center gap-4 mb-6">
          <span className="text-white text-sm">Zoom</span>
          <input
            type="range"
            value={zoom}
            min={1}
            max={3}
            step={0.1}
            aria-labelledby="Zoom"
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-full"
          />
        </div>
        <div className="flex justify-end gap-4">
          <button onClick={onClose} className="px-6 py-2 glass text-white rounded-xl font-bold">Cancel</button>
          <button onClick={onSave} className="px-6 py-2 bg-indigo-600 text-white rounded-xl font-bold">Save</button>
        </div>
      </div>
    </Modal>
  );
}

function OnboardingModal({ user, onComplete }: { user: UserProfile, onComplete: (updates: Partial<UserProfile>) => void }) {
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('Username is required');
      return;
    }
    if (username.length < 3) {
      setError('Username must be at least 3 characters');
      return;
    }
    onComplete({ name, username, bio, hasCompletedOnboarding: true });
  };

  return (
    <Modal onClose={() => {}} title="Welcome to Scratchy!">
      <form onSubmit={handleSubmit} className="p-8 space-y-8">
        <div className="text-center space-y-4">
          <div className="w-20 h-20 bg-indigo-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <Gamepad2 className="w-10 h-10 text-white" />
          </div>
          <p className="text-indigo-200">Let's set up your profile to get started.</p>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-indigo-300 mb-2">Display Name</label>
            <input 
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full p-3 glass rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 text-white"
              placeholder="Your display name"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-indigo-300 mb-2">Username</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-indigo-400">@</span>
              <input 
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                className="w-full p-3 pl-8 glass rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 text-white"
                placeholder="username"
              />
            </div>
            {error && <p className="text-red-400 text-xs mt-1">{error}</p>}
          </div>
          <div>
            <label className="block text-sm font-bold text-indigo-300 mb-2">Bio</label>
            <textarea 
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full p-3 glass rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 text-white h-24 resize-none"
              placeholder="Tell us about yourself..."
            />
          </div>
        </div>

        <button 
          type="submit"
          className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold shadow-lg shadow-indigo-500/20 transition-all"
        >
          Start Exploring
        </button>
      </form>
    </Modal>
  );
}

function UserListModal({ title, userIds, onClose, onVisitUser }: { title: string, userIds: string[], onClose: () => void, onVisitUser: (id: string) => void }) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchUsers = async () => {
      if (userIds.length === 0) {
        setLoading(false);
        return;
      }
      try {
        const userDocs = await Promise.all(userIds.map(id => getDoc(doc(db, 'users', id))));
        const userData = userDocs.filter(d => d.exists()).map(d => d.data() as UserProfile);
        setUsers(userData);
      } catch (error) {
        console.error('Error fetching users:', error);
      } finally {
        setLoading(false);
      }
    };
    fetchUsers();
  }, [userIds]);

  return (
    <Modal onClose={onClose} title={title}>
      <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto no-scrollbar">
        {loading ? (
          <div className="flex justify-center py-8">
            <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : users.length === 0 ? (
          <div className="text-center py-8 text-indigo-300/60">No users found.</div>
        ) : (
          users.map(user => (
            <div 
              key={user.id} 
              className="flex items-center gap-4 p-3 glass rounded-xl hover:bg-white/10 transition-colors cursor-pointer"
              onClick={() => {
                onVisitUser(user.id);
                onClose();
              }}
            >
              <img src={user.avatar} className="w-12 h-12 rounded-full object-cover border-2 border-indigo-500" alt="" />
              <div className="flex-1 min-w-0">
                <p className="font-bold text-white truncate">{user.name}</p>
                <p className="text-xs text-indigo-300/60 truncate">@{user.username}</p>
              </div>
              <ChevronRight className="w-5 h-5 text-indigo-300/40" />
            </div>
          ))
        )}
      </div>
    </Modal>
  );
}

interface ProfileViewProps {
  user: UserProfile;
  games: Game[];
  onGameClick: (game: Game) => void;
  isOwnProfile: boolean;
  onUpdateProfile?: (updates: Partial<UserProfile>) => Promise<void>;
  onVisitUser?: (id: string) => void;
  showToast: (message: string, type: 'success' | 'info') => void;
  currentUser?: UserProfile | null;
  onFollow?: (id: string) => void;
  onDeleteGame?: (id: string) => void;
  onCustomize?: () => void;
  onShareAccount?: (user: UserProfile) => void;
}

function ProfileView({ user, games, onGameClick, isOwnProfile, onUpdateProfile, onVisitUser, showToast, currentUser, onFollow, onDeleteGame, onCustomize, onShareAccount }: ProfileViewProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(user.name);
  const [editUsername, setEditUsername] = useState(user.username);
  const [editBio, setEditBio] = useState(user.bio);
  const [userListConfig, setUserListConfig] = useState<{ title: string, userIds: string[] } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [cropImageSrc, setCropImageSrc] = useState('');
  const [cropType, setCropType] = useState<'avatar' | 'banner'>('avatar');
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);

  const handleAvatarClick = () => {
    if (isOwnProfile) fileInputRef.current?.click();
  };

  const handleBannerClick = () => {
    if (isOwnProfile) bannerInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, type: 'avatar' | 'banner') => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setCropImageSrc(reader.result as string);
        setCropType(type);
        setCropModalOpen(true);
      };
      reader.readAsDataURL(file);
    }
    // Reset input value so the same file can be selected again
    e.target.value = '';
  };

  const handleSaveCrop = async () => {
    if (!croppedAreaPixels || !onUpdateProfile) return;
    
    try {
      showToast('Processing image...', 'info');
      const croppedImage = await getCroppedImg(cropImageSrc, croppedAreaPixels);
      
      // We can compress the cropped image directly or just use it
      // Since getCroppedImg already returns a JPEG, we can just use it
      await onUpdateProfile({ [cropType]: croppedImage });
      showToast('Image updated successfully!', 'success');
      setCropModalOpen(false);
    } catch (error) {
      console.error('Error cropping image:', error);
      showToast('Failed to process image.', 'info');
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-h-screen bg-[#0a0a0a]">
      {cropModalOpen && (
        <ImageCropperModal
          imageSrc={cropImageSrc}
          aspectRatio={cropType === 'avatar' ? 1 : 3}
          onCropComplete={setCroppedAreaPixels}
          onClose={() => setCropModalOpen(false)}
          onSave={handleSaveCrop}
        />
      )}
      {userListConfig && (
        <UserListModal 
          title={userListConfig.title}
          userIds={userListConfig.userIds}
          onClose={() => setUserListConfig(null)}
          onVisitUser={onVisitUser!}
        />
      )}
      {/* Banner Section */}
      <div 
        className={`h-64 relative group cursor-pointer overflow-hidden ${!user.banner && 'bg-indigo-600'}`}
        onClick={handleBannerClick}
      >
        {user.banner && <img src={user.banner} className="w-full h-full object-cover" alt="" />}
        {isOwnProfile && (
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <Camera className="w-10 h-10 text-white" />
            <input type="file" ref={bannerInputRef} className="hidden" onChange={(e) => handleFileChange(e, 'banner')} accept="image/*" />
          </div>
        )}
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 -mt-20 relative z-10">
        <div className="glass p-8 rounded-[2.5rem] border border-white/10 shadow-2xl">
          <div className="flex flex-col md:flex-row gap-8 items-start">
            {/* Avatar */}
            <div className="relative group shrink-0">
              <ProfileAvatar user={user} size="xl" />
              {isOwnProfile && (
                <button 
                  onClick={handleAvatarClick}
                  className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-full"
                >
                  <Camera className="w-8 h-8 text-white" />
                  <input type="file" ref={fileInputRef} className="hidden" onChange={(e) => handleFileChange(e, 'avatar')} accept="image/*" />
                </button>
              )}
            </div>

            {/* User Info */}
            <div className="flex-1 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-2">
                  {isEditing ? (
                    <div className="space-y-3">
                      <input 
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="text-3xl font-bold text-white bg-white/5 border border-white/10 rounded-xl px-4 py-2 outline-none focus:ring-2 focus:ring-indigo-500 w-full"
                        placeholder="Display Name"
                      />
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-indigo-400">@</span>
                        <input 
                          value={editUsername}
                          onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                          className="text-xl text-indigo-300 bg-white/5 border border-white/10 rounded-xl pl-8 pr-4 py-2 outline-none focus:ring-2 focus:ring-indigo-500 w-full"
                          placeholder="username"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-4">
                        <h1 className="text-4xl font-bold text-white">{user.name}</h1>
                        <div className="flex items-center gap-1.5">
                          {user.selectedBadgeIds?.map(badgeId => (
                            <BadgeIcon key={badgeId} badgeId={badgeId} />
                          ))}
                        </div>
                      </div>
                      <p className="text-xl text-indigo-300/60 font-medium">@{user.username}</p>
                      {user.status && (
                        <div className="inline-flex items-center gap-2 px-3 py-1 glass rounded-xl border border-white/5 mt-2">
                          <span className="text-sm text-indigo-300 italic">"{user.status}"</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {(user.badges || []).map((badgeId, i) => (
                  <BadgeIcon key={i} badgeId={badgeId} size="lg" />
                ))}
              </div>

              <div className="flex items-center gap-6 text-indigo-300/60 font-medium">
                <span className="flex items-center gap-2"><Globe className="w-4 h-4" /> Member since {user.joinedDate}</span>
                <span className="flex items-center gap-2"><Gamepad2 className="w-4 h-4" /> {games.length} Games</span>
                <button 
                  onClick={() => setUserListConfig({ title: 'Followers', userIds: user.followers || [] })}
                  className="flex items-center gap-2 hover:text-white transition-colors"
                >
                  <User className="w-4 h-4" /> {user.followers?.length || 0} Followers
                </button>
                <button 
                  onClick={() => setUserListConfig({ title: 'Following', userIds: user.following || [] })}
                  className="flex items-center gap-2 hover:text-white transition-colors"
                >
                  <User className="w-4 h-4" /> {user.following?.length || 0} Following
                </button>
              </div>

              {isEditing ? (
                <textarea 
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="w-full p-4 glass rounded-2xl text-indigo-100/70 outline-none focus:ring-2 focus:ring-indigo-500 h-32 resize-none"
                  placeholder="Write something about yourself..."
                />
              ) : (
                <div className="group relative">
                  <p className="text-lg text-indigo-100/80 leading-relaxed">{user.bio}</p>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3">
              {isOwnProfile ? (
                isEditing ? (
                  <div className="flex items-center gap-3">
                    <button 
                      onClick={() => setIsEditing(false)}
                      className="px-6 py-2 glass text-white rounded-xl font-bold hover:bg-white/10 transition-colors"
                    >
                      Cancel
                    </button>
                    <button 
                      onClick={async () => {
                        if (!editUsername.trim()) {
                          showToast('Username is required', 'info');
                          return;
                        }
                        await onUpdateProfile?.({ name: editName, username: editUsername, bio: editBio });
                        setIsEditing(false);
                        showToast('Profile updated!', 'success');
                      }}
                      className="px-8 py-3 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-500 transition-colors shadow-xl shadow-indigo-500/20"
                    >
                      Save Changes
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <button 
                      onClick={() => setIsEditing(true)}
                      className="w-full px-6 py-3 glass hover:bg-white/10 text-white rounded-2xl font-bold transition-all flex items-center justify-center gap-2"
                    >
                      <Edit className="w-5 h-5" />
                      Edit Profile
                    </button>
                    <button 
                      onClick={onCustomize}
                      className="w-full px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-bold transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20"
                    >
                      <Palette className="w-5 h-5" />
                      Customize
                    </button>
                    <button 
                      onClick={() => onShareAccount?.(user)}
                      className="w-full px-6 py-3 glass hover:bg-white/10 text-white rounded-2xl font-bold transition-all flex items-center justify-center gap-2"
                    >
                      <Share2 className="w-5 h-5" />
                      Share Account
                    </button>
                  </div>
                )
              ) : (
                <div className="flex flex-col gap-3">
                  {onFollow && (
                    <button 
                      onClick={() => onFollow(user.id)}
                      className={`px-8 py-3 rounded-2xl font-bold shadow-xl transition-all ${
                        currentUser?.following?.includes(user.id) 
                          ? 'bg-white/10 hover:bg-white/20 text-white' 
                          : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                      }`}
                    >
                      {currentUser?.following?.includes(user.id) ? 'Unfollow' : 'Follow'}
                    </button>
                  )}
                  <button 
                    onClick={() => onShareAccount?.(user)}
                    className="w-full px-6 py-3 glass hover:bg-white/10 text-white rounded-2xl font-bold transition-all flex items-center justify-center gap-2"
                  >
                    <Share2 className="w-5 h-5" />
                    Share Account
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Tabs/Sections */}
          <div className="mt-12 border-t border-white/5 pt-12">
            <h2 className="text-2xl font-bold text-white mb-8 flex items-center gap-3">
              <Gamepad2 className="w-6 h-6 text-indigo-500" /> 
              {isOwnProfile ? 'Your Creations' : `${user.name}'s Creations`}
            </h2>
            
            {games.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {games.map((game, i) => (
                  <GameCard 
                    key={game.id} 
                    game={game} 
                    index={i} 
                    onClick={() => onGameClick(game)} 
                    onVisitUser={onVisitUser}
                    onDelete={onDeleteGame}
                    onShare={(g) => {
                      const url = `https://scratch.mit.edu/projects/${getScratchId(g)}`;
                      navigator.clipboard.writeText(url).then(() => {
                        showToast('Link copied to clipboard!', 'info');
                      });
                    }}
                    isOwner={currentUser?.id === game.creatorId}
                  />
                ))}
              </div>
            ) : (
              <div className="text-center py-20 glass rounded-[2rem] border border-dashed border-white/10">
                <Gamepad2 className="w-16 h-16 text-white/10 mx-auto mb-4" />
                <p className="text-indigo-300/40 font-medium">No games published yet</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

interface SettingsViewProps {
  user: UserProfile;
  onUpdateProfile: (updates: Partial<UserProfile>) => Promise<void>;
  onRedeemCode: (code: string) => Promise<void>;
}

function SettingsView({ user, onUpdateProfile, onRedeemCode }: SettingsViewProps) {
  const [redeemCode, setRedeemCode] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);

  const defaultSettings = {
    emailNotifications: true,
    publicProfile: true,
    darkMode: true,
    animatedBackground: true,
    showOnlineStatus: false,
    allowComments: true
  };

  const settings = user.settings || defaultSettings;

  const handleToggle = async (key: keyof typeof defaultSettings) => {
    const newSettings = { ...settings, [key]: !settings[key] };
    await onUpdateProfile({ settings: newSettings });
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="p-8 max-w-4xl mx-auto">
      <h1 className="text-4xl font-bold text-white mb-12">Settings</h1>
      <div className="space-y-6">
        <SettingsGroup title="Account" icon={<User className="w-5 h-5" />}>
          <SettingsItem 
            label="Email Notifications" 
            description="Receive updates about your games" 
            active={settings.emailNotifications} 
            onToggle={() => handleToggle('emailNotifications')} 
          />
          <SettingsItem 
            label="Public Profile" 
            description="Make your profile visible to everyone" 
            active={settings.publicProfile} 
            onToggle={() => handleToggle('publicProfile')} 
          />
        </SettingsGroup>
        <SettingsGroup title="Appearance" icon={<Palette className="w-5 h-5" />}>
          <SettingsItem 
            label="Dark Mode" 
            description="Use the dark theme across the app" 
            active={settings.darkMode} 
            onToggle={() => handleToggle('darkMode')} 
          />
          <SettingsItem 
            label="Animated Background" 
            description="Enable the moving gradient background" 
            active={settings.animatedBackground} 
            onToggle={() => handleToggle('animatedBackground')} 
          />
        </SettingsGroup>
        <SettingsGroup title="Privacy" icon={<Shield className="w-5 h-5" />}>
          <SettingsItem 
            label="Show Online Status" 
            description="Let others see when you are active" 
            active={settings.showOnlineStatus} 
            onToggle={() => handleToggle('showOnlineStatus')} 
          />
          <SettingsItem 
            label="Allow Comments" 
            description="Enable comments on your published games" 
            active={settings.allowComments} 
            onToggle={() => handleToggle('allowComments')} 
          />
        </SettingsGroup>

        <SettingsGroup title="Special" icon={<Zap className="w-5 h-5" />}>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-bold text-white/60 block mb-2">Redeem Code</label>
              <div className="flex gap-3">
                <input
                  type="text"
                  value={redeemCode}
                  onChange={(e) => setRedeemCode(e.target.value)}
                  placeholder="Enter code..."
                  className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-indigo-500 transition-all"
                />
                <button
                  onClick={async () => {
                    setIsRedeeming(true);
                    await onRedeemCode(redeemCode);
                    setRedeemCode('');
                    setIsRedeeming(false);
                  }}
                  disabled={!redeemCode.trim() || isRedeeming}
                  className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-all flex items-center gap-2"
                >
                  {isRedeeming ? 'Redeeming...' : 'Redeem'}
                </button>
              </div>
              <p className="text-xs text-white/40 mt-2">Enter a special code to unlock exclusive rewards.</p>
            </div>
          </div>
        </SettingsGroup>
      </div>
    </motion.div>
  );
}

interface SettingsGroupProps {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}

function SettingsGroup({ title, icon, children }: SettingsGroupProps) {
  return (
    <div className="glass p-8 rounded-[2rem]">
      <div className="flex items-center gap-3 mb-6">
        <div className="p-2 bg-indigo-600/20 rounded-lg text-indigo-500">{icon}</div>
        <h3 className="text-xl font-bold text-white">{title}</h3>
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

interface SettingsItemProps {
  label: string;
  description: string;
  active?: boolean;
  onToggle?: () => void;
}

function SettingsItem({ label, description, active = false, onToggle }: SettingsItemProps) {
  return (
    <div className="flex items-center justify-between p-4 hover:bg-white/5 rounded-2xl transition-colors cursor-pointer" onClick={onToggle}>
      <div>
        <p className="font-bold text-white">{label}</p>
        <p className="text-sm text-indigo-300/40">{description}</p>
      </div>
      <div className={`w-12 h-6 rounded-full relative transition-colors ${active ? 'bg-indigo-600' : 'bg-white/10'}`}>
        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${active ? 'left-7' : 'left-1'}`} />
      </div>
    </div>
  );
}

function UserSearchView({ searchQuery, setSearchQuery, results, isSearching, onVisitUser }: { 
  searchQuery: string, 
  setSearchQuery: (q: string) => void, 
  results: UserProfile[], 
  isSearching: boolean,
  onVisitUser: (id: string) => void
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="p-8 max-w-6xl mx-auto">
      <div className="mb-12 space-y-4">
        <h1 className="text-4xl font-bold text-white">Find People</h1>
        <p className="text-indigo-300/60">Search for other creators by their name</p>
        
        <div className="relative max-w-2xl">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-indigo-400 w-5 h-5" />
          <input 
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name..."
            className="w-full pl-12 pr-4 py-4 glass rounded-2xl text-white outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {isSearching ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="glass p-6 rounded-3xl animate-pulse space-y-4">
              <div className="w-16 h-16 bg-white/10 rounded-full mx-auto" />
              <div className="h-4 bg-white/10 rounded w-3/4 mx-auto" />
              <div className="h-3 bg-white/10 rounded w-1/2 mx-auto" />
            </div>
          ))
        ) : results.length > 0 ? (
          results.map((user) => (
            <motion.div 
              key={user.id}
              whileHover={{ y: -5 }}
              onClick={() => onVisitUser(user.id)}
              className="glass p-6 rounded-3xl cursor-pointer hover:bg-white/10 transition-all text-center space-y-4 group"
            >
              <div className="relative mx-auto w-20 h-20">
                <ProfileAvatar user={user} size="lg" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white group-hover:text-indigo-400 transition-colors">{user.name}</h3>
                <p className="text-sm text-indigo-300/60">@{user.username}</p>
              </div>
              <div className="flex justify-center gap-1.5">
                {user.selectedBadgeIds?.slice(0, 3).map(badgeId => (
                  <BadgeIcon key={badgeId} badgeId={badgeId} size="sm" />
                ))}
              </div>
              <button className="w-full py-2 glass rounded-xl text-xs font-bold text-indigo-300 group-hover:bg-indigo-600 group-hover:text-white transition-all">
                View Profile
              </button>
            </motion.div>
          ))
        ) : searchQuery ? (
          <div className="col-span-full text-center py-20">
            <User className="w-16 h-16 text-white/10 mx-auto mb-4" />
            <p className="text-indigo-300/40 font-medium">No users found matching "{searchQuery}"</p>
          </div>
        ) : (
          <div className="col-span-full text-center py-20">
            <Search className="w-16 h-16 text-white/10 mx-auto mb-4" />
            <p className="text-indigo-300/40 font-medium">Start typing to search for creators</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function NotificationsView({ notifications, onMarkAsRead }: { notifications: Notification[], onMarkAsRead: (id: string) => void }) {
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="p-8 max-w-3xl mx-auto">
      <h1 className="text-4xl font-bold text-white mb-12">Notifications</h1>
      <div className="space-y-4">
        {notifications.length > 0 ? (
          notifications.map(notif => (
            <NotificationItem 
              key={notif.id}
              icon={
                notif.type === 'like' ? <Heart className="text-red-500" /> :
                notif.type === 'follow' ? <User className="text-emerald-500" /> :
                notif.type === 'comment' ? <MessageSquare className="text-indigo-500" /> :
                notif.type === 'rating' ? <Star className="text-yellow-500 fill-current" /> :
                <Zap className="text-yellow-500" />
              }
              text={`${notif.senderName} ${notif.text}`}
              time={notif.timestamp?.toDate ? notif.timestamp.toDate().toLocaleTimeString() : 'Just now'}
              read={notif.read}
              onClick={() => onMarkAsRead(notif.id)}
            />
          ))
        ) : (
          <div className="text-center py-20 opacity-30">
            <BellRing className="w-16 h-16 mx-auto mb-4" />
            <p>No notifications yet</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

interface NotificationItemProps {
  key?: string;
  icon: React.ReactNode;
  text: string;
  time: string;
  read: boolean;
  onClick: () => void;
}

function NotificationItem({ icon, text, time, read, onClick }: NotificationItemProps) {
  return (
    <div 
      onClick={onClick}
      className={`glass p-6 rounded-2xl flex items-center gap-4 hover:bg-white/10 transition-colors cursor-pointer relative ${!read ? 'border-l-4 border-indigo-500' : ''}`}
    >
      <div className="p-3 bg-white/5 rounded-xl">{icon}</div>
      <div className="flex-1">
        <p className="text-white font-medium">{text}</p>
        <p className="text-xs text-indigo-300/40">{time}</p>
      </div>
      {!read && <div className="w-2 h-2 bg-indigo-500 rounded-full" />}
    </div>
  );
}

interface ChatViewProps {
  currentUser: UserProfile;
  showToast: (message: string, type: 'success' | 'info') => void;
  onVisitUser: (id: string) => void;
  onUpdateAchievement: (id: string, val: number) => Promise<void>;
}

function ChatView({ currentUser, showToast, onVisitUser, onUpdateAchievement }: ChatViewProps) {
  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [activeFriend, setActiveFriend] = useState<UserProfile | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Fetch friends (users that current user is following AND who follow back)
  useEffect(() => {
    if (!currentUser.following || currentUser.following.length === 0) {
      setFriends([]);
      return;
    }
    
    // Listen to all users that current user follows
    // Firestore 'in' limit is 10, but for now we'll just take the first 10
    const q = query(collection(db, 'users'), where('id', 'in', currentUser.following.slice(0, 10)));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const users = snapshot.docs.map(doc => doc.data() as UserProfile);
      const mutuals = users.filter(u => u.following?.includes(currentUser.id));
      setFriends(mutuals);
    }, (error) => {
      console.error("Error fetching friends", error);
    });

    return () => unsubscribe();
  }, [currentUser.following, currentUser.id]);

  // Listen for messages with active friend
  useEffect(() => {
    if (!activeFriend) return;

    const chatId = [currentUser.id, activeFriend.id].sort().join('_');
    const q = query(collection(db, 'chats', chatId, 'messages'), orderBy('timestamp', 'asc'));
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as ChatMessage));
      setMessages(msgs);
      
      // Mark unread messages as read
      snapshot.docs.forEach(async (docSnap) => {
        const data = docSnap.data();
        if (data.receiverId === currentUser.id && !data.read) {
          await updateDoc(docSnap.ref, { read: true });
        }
      });
      
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    });

    return () => unsubscribe();
  }, [activeFriend, currentUser.id]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFriend || !newMessage.trim()) return;

    const chatId = [currentUser.id, activeFriend.id].sort().join('_');
    const messageData = {
      senderId: currentUser.id,
      receiverId: activeFriend.id,
      text: newMessage.trim(),
      timestamp: serverTimestamp(),
      read: false
    };

    try {
      await addDoc(collection(db, 'chats', chatId, 'messages'), messageData);
      
      // Update Achievement
      await onUpdateAchievement('msg_50', 1);

      // Create notification for receiver
      await createNotification(activeFriend.id, {
        type: 'message',
        senderId: currentUser.id,
        senderName: currentUser.name,
        senderAvatar: currentUser.avatar,
        text: 'sent you a message'
      });
      
      setNewMessage('');
    } catch (error) {
      showToast('Failed to send message', 'info');
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-screen flex p-4 md:p-8 gap-6 max-w-7xl mx-auto">
      {/* Friends List Sidebar */}
      <div className="w-80 glass rounded-[2rem] flex flex-col overflow-hidden shrink-0">
        <div className="p-6 border-b border-white/5">
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-indigo-500" /> Messages
          </h2>
          <p className="text-sm text-indigo-300/60 mt-1">Chat with your mutual followers</p>
        </div>
        
        <div className="flex-1 overflow-y-auto p-4 space-y-2 custom-scrollbar">
          {friends.length > 0 ? (
            friends.map(friend => (
              <button
                key={friend.id}
                onClick={() => setActiveFriend(friend)}
                className={`w-full flex items-center gap-4 p-3 rounded-2xl transition-all ${
                  activeFriend?.id === friend.id 
                    ? 'bg-indigo-600 shadow-lg' 
                    : 'hover:bg-white/5'
                }`}
              >
                <div className="relative">
                  <ProfileAvatar user={friend} size="md" />
                </div>
                <div className="text-left flex-1 min-w-0">
                  <p className="text-white font-bold truncate">{friend.name}</p>
                </div>
              </button>
            ))
          ) : (
            <div className="text-center p-6 opacity-50">
              <User className="w-12 h-12 mx-auto mb-2 text-indigo-300" />
              <p className="text-sm text-indigo-200">Follow users who follow you back to start chatting!</p>
            </div>
          )}
        </div>
      </div>

      {/* Chat Area */}
      <div className="flex-1 glass rounded-[2rem] flex flex-col overflow-hidden">
        {activeFriend ? (
          <>
            {/* Chat Header */}
            <div className="p-6 border-b border-white/5 flex items-center justify-between bg-white/5">
              <div className="flex items-center gap-4 cursor-pointer hover:opacity-80 transition-opacity" onClick={() => onVisitUser(activeFriend.id)}>
                <ProfileAvatar user={activeFriend} size="md" />
                <div>
                  <h3 className="text-xl font-bold text-white">{activeFriend.name}</h3>
                  <div className="text-sm text-indigo-300/60 flex items-center gap-1">
                    <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" /> Online
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button className="p-3 glass rounded-xl hover:bg-white/10 transition-colors">
                  <Camera className="w-5 h-5 text-indigo-300" />
                </button>
                <button className="p-3 glass rounded-xl hover:bg-white/10 transition-colors">
                  <Info className="w-5 h-5 text-indigo-300" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
              {messages.map(msg => {
                const isMe = msg.senderId === currentUser.id;
                return (
                  <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[70%] p-4 rounded-2xl ${
                      isMe 
                        ? 'bg-indigo-600 text-white rounded-tr-sm' 
                        : 'glass text-indigo-100 rounded-tl-sm'
                    }`}>
                      <p>{msg.text}</p>
                      <p className={`text-[10px] mt-1 ${isMe ? 'text-indigo-200' : 'text-indigo-300/50'}`}>
                        {msg.timestamp?.toDate ? msg.timestamp.toDate().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : 'Sending...'}
                      </p>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <form onSubmit={handleSendMessage} className="p-4 border-t border-white/5 bg-white/5">
              <div className="relative">
                <input
                  type="text"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder={`Message ${activeFriend.name}...`}
                  className="w-full pl-6 pr-14 py-4 glass rounded-2xl outline-none focus:ring-2 focus:ring-indigo-500 text-white"
                />
                <button 
                  type="submit"
                  disabled={!newMessage.trim()}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-indigo-600 hover:bg-indigo-500 rounded-xl text-white disabled:opacity-50 transition-colors"
                >
                  <Send className="w-5 h-5" />
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center opacity-50">
            <MessageSquare className="w-20 h-20 text-indigo-300 mb-4" />
            <h3 className="text-2xl font-bold text-white mb-2">Your Messages</h3>
            <p className="text-indigo-200">Select a friend to start chatting</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

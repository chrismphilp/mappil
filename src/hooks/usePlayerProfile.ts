import { createContext, useContext, useCallback, useEffect, useState } from 'react';
import {
  clearLocalProgress,
  loadPlayerProfile,
  isSessionOnly,
  recordCompletedRun,
  updatePlayerUsername,
} from '../lib/playerProfileStorage';

export function useProfileState() {
  const [profile, setProfile] = useState(() => loadPlayerProfile());

  useEffect(() => {
    const refresh = () => setProfile(loadPlayerProfile());
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  const updateUsername = useCallback((username: string) => {
    const nextProfile = updatePlayerUsername(username);
    setProfile(nextProfile);
    return nextProfile;
  }, []);

  const recordRun = useCallback((input: Parameters<typeof recordCompletedRun>[0]) => {
    const result = recordCompletedRun(input);
    setProfile(result.profile);
    return result;
  }, []);

  const clearProfile = useCallback(() => {
    const nextProfile = clearLocalProgress();
    setProfile(nextProfile);
    return nextProfile;
  }, []);

  return {
    profile,
    sessionOnly: isSessionOnly(),
    updateUsername,
    recordRun,
    clearProfile,
  };
}

export const ProfileContext = createContext<ReturnType<typeof useProfileState> | null>(null);

export function usePlayerProfile() {
  const context = useContext(ProfileContext);
  if (!context) throw new Error('Missing player profile');
  return context;
}

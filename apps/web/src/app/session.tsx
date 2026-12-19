import { createContext, useContext, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { demoExamId } from '@parikshahub/contracts';
type Session = { accessToken: string; role: string; subject: string };
const SessionContext = createContext<{ session: Session | null; signIn: (session: Session) => void; signOut: () => void; examId: string; setExamId: (id: string) => void } | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [examId, setExamId] = useState(demoExamId);
  const client = useQueryClient();
  return <SessionContext.Provider value={{ session, examId, setExamId, signIn: next => { client.clear(); setExamId(demoExamId); setSession(next); }, signOut: () => { setSession(null); setExamId(demoExamId); client.clear(); } }}>{children}</SessionContext.Provider>;
}
export function useSession() { const value = useContext(SessionContext); if (!value) throw new Error('Session provider missing'); return value; }

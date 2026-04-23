'use client';

import { useState, useEffect, useRef } from 'react';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  doc, 
  Timestamp, 
  orderBy,
  limit,
  deleteDoc,
  getDocs
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, db, googleProvider, signInWithPopup, signOut } from '@/lib/firebase';
import { handleFirestoreError } from '@/lib/firestore-errors';
import { format, differenceInSeconds, startOfMonth, endOfMonth, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { 
  Play, 
  Square, 
  Clock, 
  ClipboardList, 
  LogOut, 
  User as UserIcon, 
  Calendar,
  FileText,
  Trash2,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface WorkLog {
  id: string;
  userId: string;
  startTime: string;
  endTime?: string;
  notes: string;
  date: string;
  status: 'running' | 'completed';
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<WorkLog[]>([]);
  const [activeLog, setActiveLog] = useState<WorkLog | null>(null);
  const [notes, setNotes] = useState('');
  const [elapsedTime, setElapsedTime] = useState(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Fetch logs and handle active timer
  useEffect(() => {
    if (!user) return;

    const q = query(
      collection(db, 'workLogs'),
      where('userId', '==', user.uid),
      orderBy('startTime', 'desc'),
      limit(20)
    );

    const unsubscribe = onSnapshot(q, 
      (snapshot) => {
        const fetchedLogs = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as WorkLog[];
        
        setLogs(fetchedLogs);
        
        const running = fetchedLogs.find(l => l.status === 'running');
        if (running) {
          setActiveLog(running);
          setNotes(running.notes || '');
          // Update elapsed time initial
          const start = new Date(running.startTime);
          setElapsedTime(differenceInSeconds(new Date(), start));
        } else {
          setActiveLog(null);
          setElapsedTime(0);
        }
      },
      (error) => handleFirestoreError(error, 'list', 'workLogs')
    );

    return () => unsubscribe();
  }, [user]);

  // Timer interval
  useEffect(() => {
    if (activeLog) {
      timerRef.current = setInterval(() => {
        const start = new Date(activeLog.startTime);
        setElapsedTime(differenceInSeconds(new Date(), start));
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [activeLog]);

  const handleStart = async () => {
    if (!user) return;
    try {
      const now = new Date();
      const newLog = {
        userId: user.uid,
        startTime: now.toISOString(),
        date: format(now, 'yyyy-MM-dd'),
        notes: notes,
        status: 'running'
      };
      await addDoc(collection(db, 'workLogs'), newLog);
    } catch (error) {
      handleFirestoreError(error, 'create', 'workLogs');
    }
  };

  const handleStop = async () => {
    if (!activeLog) return;
    try {
      const logRef = doc(db, 'workLogs', activeLog.id);
      await updateDoc(logRef, {
        endTime: new Date().toISOString(),
        status: 'completed',
        notes: notes,
        updatedAt: new Date().toISOString()
      });
      setNotes('');
    } catch (error) {
      handleFirestoreError(error, 'update', `workLogs/${activeLog.id}`);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Tem certeza que deseja excluir este registro?')) return;
    try {
      await deleteDoc(doc(db, 'workLogs', id));
    } catch (error) {
      handleFirestoreError(error, 'delete', `workLogs/${id}`);
    }
  };

  const generateReport = async () => {
    if (!user) return;
    
    // Default to current month
    const start = startOfMonth(new Date());
    const end = endOfMonth(new Date());

    try {
      const q = query(
        collection(db, 'workLogs'),
        where('userId', '==', user.uid),
        where('date', '>=', format(start, 'yyyy-MM-dd')),
        where('date', '<=', format(end, 'yyyy-MM-dd')),
        orderBy('date', 'asc')
      );
      
      const snapshot = await getDocs(q);
      const reportLogs = snapshot.docs.map(d => d.data() as WorkLog);
      
      if (reportLogs.length === 0) {
        alert('Nenhum registro encontrado para este mês.');
        return;
      }

      let reportText = `Relatório de Horas - ${format(new Date(), 'MMMM yyyy', { locale: ptBR })}\n`;
      reportText += `--------------------------------------------------\n\n`;
      
      let totalSeconds = 0;

      reportLogs.forEach(l => {
        if (l.status === 'completed' && l.endTime) {
          const s = new Date(l.startTime);
          const e = new Date(l.endTime);
          const diff = differenceInSeconds(e, s);
          totalSeconds += diff;
          
          const hours = Math.floor(diff / 3600);
          const minutes = Math.floor((diff % 3600) / 60);
          
          reportText += `Data: ${format(parseISO(l.date), 'dd/MM/yyyy')}\n`;
          reportText += `Período: ${format(s, 'HH:mm')} - ${format(e, 'HH:mm')} (${hours}h ${minutes}m)\n`;
          reportText += `Notas: ${l.notes || 'Sem observações'}\n`;
          reportText += `--------------------------------------------------\n`;
        }
      });

      const totalHours = Math.floor(totalSeconds / 3600);
      const totalMinutes = Math.floor((totalSeconds % 3600) / 60);
      reportText += `\nTOTAL ACUMULADO: ${totalHours}h ${totalMinutes}m`;

      // Download as text file
      const blob = new Blob([reportText], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `relatorio-horas-${format(new Date(), 'yyyy-MM')}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      handleFirestoreError(error, 'list', 'workLogs');
    }
  };

  const formatElapsedTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-50">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl"
        >
          <div className="bg-blue-600 p-8 text-center text-white">
            <Clock className="mx-auto mb-4 h-12 w-12" />
            <h1 className="text-2xl font-bold tracking-tight">WorkLog</h1>
            <p className="mt-2 text-blue-100">Controle suas horas remotas com facilidade.</p>
          </div>
          <div className="p-8">
            <button
              onClick={() => signInWithPopup(auth, googleProvider)}
              className="flex w-full items-center justify-center gap-3 rounded-lg border-2 border-gray-200 bg-white py-3 font-medium text-gray-700 transition-all hover:border-blue-500 hover:bg-gray-50"
            >
              <img src="https://www.google.com/favicon.ico" alt="Google" className="h-5 w-5" />
              Entrar com Google
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 md:px-8">
      {/* Header */}
      <header className="mb-10 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock className="h-8 w-8 text-blue-600" />
          <h1 className="text-2xl font-bold text-gray-900 font-sans tracking-tight">WorkLog</h1>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="hidden text-sm font-medium text-gray-600 md:block">{user.displayName}</span>
            <div className="h-8 w-8 overflow-hidden rounded-full border border-gray-200">
              {user.photoURL ? (
                <img src={user.photoURL} alt={user.displayName || ''} />
              ) : (
                <UserIcon className="h-full w-full p-1 text-gray-400" />
              )}
            </div>
          </div>
          <button 
            onClick={() => signOut(auth)}
            className="rounded-full p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-red-500"
            title="Sair"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </header>

      <main className="grid gap-8">
        {/* Timer Section */}
        <section className="rounded-3xl bg-white p-8 shadow-sm border border-gray-100">
          <div className="flex flex-col items-center justify-center text-center">
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-widest text-gray-500">
              {activeLog ? 'Sessão em Andamento' : 'Novo Registro'}
            </h2>
            <div className="mb-8 font-mono text-7xl font-light tracking-tighter text-gray-900 md:text-8xl">
              {formatElapsedTime(elapsedTime)}
            </div>
            
            <div className="mb-8 w-full max-w-lg">
              <label htmlFor="notes" className="mb-2 block text-sm font-medium text-gray-700 text-left">
                Observações do dia
              </label>
              <textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="O que você está realizando agora?"
                className="w-full rounded-xl border border-gray-200 bg-gray-50 p-4 text-gray-800 transition-all focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100 outline-none"
                rows={3}
              />
            </div>

            <div className="flex gap-4">
              {!activeLog ? (
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={handleStart}
                  className="flex items-center gap-2 rounded-full bg-blue-600 px-10 py-4 font-bold text-white shadow-lg shadow-blue-200 transition-all hover:bg-blue-700"
                >
                  <Play className="h-5 w-5 fill-current" />
                  Iniciar Trabalho
                </motion.button>
              ) : (
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={handleStop}
                  className="flex items-center gap-2 rounded-full bg-red-500 px-10 py-4 font-bold text-white shadow-lg shadow-red-200 transition-all hover:bg-red-600"
                >
                  <Square className="h-5 w-5 fill-current" />
                  Encerrar Sessão
                </motion.button>
              )}
            </div>
          </div>
        </section>

        {/* Global Stats/Actions */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h3 className="text-xl font-bold text-gray-900">Registros Recentes</h3>
          <button
            onClick={generateReport}
            className="flex items-center gap-2 rounded-xl bg-white border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 shadow-sm transition-all hover:bg-gray-50 active:translate-y-0.5"
          >
            <FileText className="h-4 w-4 text-blue-600" />
            Gerar Relatório Mensal
          </button>
        </div>

        {/* Logs List */}
        <div className="space-y-4">
          <AnimatePresence initial={false}>
            {logs.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-gray-200 p-12 text-center text-gray-400">
                <ClipboardList className="mx-auto mb-4 h-12 w-12 opacity-50" />
                <p>Nenhum registro encontrado.</p>
              </div>
            ) : (
              logs.map((log) => (
                <motion.div
                  key={log.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  className={`relative overflow-hidden rounded-2xl bg-white p-5 shadow-sm border ${
                    log.status === 'running' ? 'border-blue-200 ring-2 ring-blue-50' : 'border-gray-100'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className={`rounded-xl p-3 ${
                        log.status === 'running' ? 'bg-blue-100 text-blue-600' : 'bg-gray-100 text-gray-500'
                      }`}>
                        {log.status === 'running' ? <Play className="h-5 w-5" /> : <Calendar className="h-5 w-5" />}
                      </div>
                      <div>
                        <div className="font-bold text-gray-900">
                          {format(parseISO(log.date), "EEEE, dd 'de' MMMM", { locale: ptBR })}
                        </div>
                        <div className="text-sm font-medium text-gray-500">
                          {format(new Date(log.startTime), 'HH:mm')}
                          {log.endTime ? ` - ${format(new Date(log.endTime), 'HH:mm')}` : ' - em aberto'}
                          {log.endTime && (
                            <span className="ml-2 font-mono text-xs font-semibold uppercase text-blue-600">
                                {(() => {
                                  const diff = differenceInSeconds(new Date(log.endTime), new Date(log.startTime));
                                  const h = Math.floor(diff / 3600);
                                  const m = Math.floor((diff % 3600) / 60);
                                  return `${h}h ${m}m`;
                                })()}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-2">
                       {log.status === 'completed' && (
                         <button 
                           onClick={() => handleDelete(log.id)}
                           className="p-2 text-gray-300 hover:text-red-500 transition-colors"
                         >
                           <Trash2 className="h-4 w-4" />
                         </button>
                       )}
                       {log.status === 'completed' && log.notes && (
                        <div className="group relative">
                           <FileText className="h-5 w-5 text-gray-300 cursor-help" />
                           <div className="absolute right-0 bottom-full mb-2 hidden w-48 rounded-lg bg-gray-900 p-2 text-xs text-white opacity-0 transition-opacity group-hover:block group-hover:opacity-100">
                             {log.notes}
                           </div>
                        </div>
                       )}
                    </div>
                  </div>
                  {log.status === 'running' && (
                    <div className="mt-4 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75"></span>
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-500"></span>
                      </span>
                      CRONÔMETRO ATIVO
                    </div>
                  )}
                  {log.status === 'completed' && log.notes && (
                    <div className="mt-3 border-t border-gray-50 pt-3 text-sm text-gray-600 italic">
                      &quot;{log.notes}&quot;
                    </div>
                  )}
                </motion.div>
              ))
            )}
          </AnimatePresence>
        </div>
      </main>

      <footer className="mt-20 pt-8 border-t border-gray-100 text-center text-sm text-gray-400">
        <p>&copy; {new Date().getFullYear()} WorkLog. Registro de Horas Remotas.</p>
      </footer>
    </div>
  );
}

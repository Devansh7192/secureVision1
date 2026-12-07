import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import api from '../lib/api';

interface StudentEntry {
  sessionId: string;
  studentId: string;
  studentEmail: string;
  joinedAt: string;
  status: 'active' | 'flagged' | 'warning' | 'completed' | 'terminated';
  recentEvents: Array<{ type: string; severity: string; ts: string }>;
  flagCount: number;
  platform?: string;
  score?: number;
  maxPoints?: number;
  webcamImage?: string;
  micVolume?: number;
  baselinePhoto?: string;
  registeredPhoto?: string;
  faceMatchStatus?: string;
  faceConfidence?: number;
  faceReason?: string;
  idCardPhoto?: string;
  registeredIdCard?: string;
  idMatchStatus?: string;
  idConfidence?: number;
  idReason?: string;
}

interface Flag {
  id?: string;
  ruleId: string;
  severity: string;
  name: string;
  sessionId: string;
  timestamp: string;
  createdAt?: string;
}

function TimeElapsed({ joinedAt }: { joinedAt: string }) {
  const [elapsed, setElapsed] = useState('');

  useEffect(() => {
    const update = () => {
      const diff = Math.floor((Date.now() - new Date(joinedAt).getTime()) / 1000);
      const m = Math.floor(diff / 60);
      const s = String(diff % 60).padStart(2, '0');
      setElapsed(`${m}:${s}`);
    };
    update();
    const int = setInterval(update, 1000);
    return () => clearInterval(int);
  }, [joinedAt]);

  return <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{elapsed}</span>;
}

function calculateTrustScore(flags: any[]) {
  let score = 100;
  flags.forEach((f) => {
    const sev = String(f.severity).toUpperCase();
    if (sev === 'HIGH') score -= 40;
    else if (sev === 'MEDIUM') score -= 15;
    else if (sev === 'LOW') score -= 5;
  });
  return Math.max(0, score);
}

function getTrustLabel(score: number) {
  if (score >= 90) return { label: 'HIGH TRUST', color: 'var(--green)', bg: 'var(--green-bg)' };
  if (score >= 70) return { label: 'MED SUSPICION', color: 'var(--yellow)', bg: 'var(--yellow-bg)' };
  return { label: 'HIGH SUSPICION', color: 'var(--red)', bg: 'var(--red-bg)' };
}

export default function MonitorPage() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [students, setStudents] = useState<Record<string, StudentEntry>>({});
  const [flags, setFlags] = useState<Flag[]>([]);
  const [connected, setConnected] = useState(false);
  const [selectedCompareStudent, setSelectedCompareStudent] = useState<StudentEntry | null>(null);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const token = sessionStorage.getItem('token');
    const socket = io('/exam', {
      path: '/ws',
      auth: { token },
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      socket.emit('professor:monitor', { examId });
    });

    socket.on('disconnect', () => setConnected(false));

    socket.on('monitor:init', ({ activeSessions }: { activeSessions: Array<any> }) => {
      const initial: Record<string, StudentEntry> = {};
      const newFlags: Flag[] = [];

      activeSessions.forEach((s) => {
        let derivedStatus = s.status ? s.status.toLowerCase() : 'active';
        let flagCount = s.flags ? s.flags.length : 0;
        let platform: string | undefined;
        let score: number | undefined;
        let maxPoints: number | undefined;

        if (s.flags && s.flags.length > 0) {
          s.flags.forEach((f: any) => newFlags.push({ ...f, sessionId: s.id, name: f.name || f.notes || f.ruleId }));
        }

        const recentEvents = (s.events || []).map((e: any) => {
          if (e.type === 'daemon_heartbeat' && e.payloadJson && !platform) {
            try { const p = JSON.parse(e.payloadJson); platform = p.platform; } catch {}
          }
          if (e.type === 'exam_submitted' && e.payloadJson) {
            try { const p = JSON.parse(e.payloadJson); score = p.score; maxPoints = p.maxPoints; } catch {}
            derivedStatus = 'completed';
          }
          return { type: e.type, severity: e.severity, ts: e.timestamp };
        });

        if (derivedStatus === 'active') {
          const hasHigh =
            (s.events || []).some((e: any) => e.severity === 'HIGH') ||
            (s.flags || []).some((f: any) => f.severity === 'HIGH') ||
            s.faceMatchStatus === 'MISMATCH' ||
            s.faceMatchStatus === 'MULTIPLE_FACES' ||
            s.idMatchStatus === 'MISMATCH';
          const hasMed =
            (s.events || []).some((e: any) => e.severity === 'MEDIUM') ||
            (s.flags || []).some((f: any) => f.severity === 'MEDIUM') ||
            s.faceMatchStatus === 'NO_FACE' ||
            s.idMatchStatus === 'NO_ID';
          if (hasHigh) derivedStatus = 'flagged';
          else if (hasMed) derivedStatus = 'warning';
        }

        initial[s.id] = {
          sessionId: s.id,
          studentId: s.user.id,
          studentEmail: s.user.email,
          joinedAt: s.startedAt || new Date().toISOString(),
          status: derivedStatus as any,
          recentEvents: recentEvents.slice(0, 5),
          flagCount,
          platform,
          score,
          maxPoints,
          baselinePhoto: s.baselinePhoto,
          registeredPhoto: s.registeredPhoto ?? s.user?.facePhoto ?? null,
          faceMatchStatus: s.faceMatchStatus || 'VERIFIED',
          idCardPhoto: s.idCardPhoto,
          registeredIdCard: s.registeredIdCard ?? s.user?.idCardPhoto ?? null,
          idMatchStatus: s.idMatchStatus || 'VERIFIED',
        };
      });

      setStudents(initial);
      if (newFlags.length > 0) {
        setFlags((prev) => {
          const map = new Map();
          [...prev, ...newFlags].forEach((f) => map.set(f.id || (f.sessionId + (f.timestamp || f.createdAt || '')), f));
          return Array.from(map.values()).sort((a, b) => new Date(b.timestamp || b.createdAt).getTime() - new Date(a.timestamp || a.createdAt).getTime());
        });
      }
    });

    socket.on('student:entered', (data: any) => {
      const incomingFlags: Flag[] = Array.isArray(data.flags) ? data.flags : [];
      const hasHigh =
        data.faceMatchStatus === 'MISMATCH' ||
        data.faceMatchStatus === 'MULTIPLE_FACES' ||
        data.idMatchStatus === 'MISMATCH' ||
        incomingFlags.some((f) => f.severity === 'HIGH');
      const hasMed =
        data.faceMatchStatus === 'NO_FACE' ||
        data.idMatchStatus === 'NO_ID' ||
        incomingFlags.some((f) => f.severity === 'MEDIUM');

      setStudents((prev) => ({
        ...prev,
        [data.sessionId]: {
          ...data,
          joinedAt: new Date().toISOString(),
          status: hasHigh ? 'flagged' : hasMed ? 'warning' : 'active',
          recentEvents: [],
          flagCount: incomingFlags.length,
          baselinePhoto: data.baselinePhoto,
          registeredPhoto: data.registeredPhoto ?? null,
          faceMatchStatus: data.faceMatchStatus || 'VERIFIED',
          idCardPhoto: data.idCardPhoto,
          registeredIdCard: data.registeredIdCard ?? null,
          idMatchStatus: data.idMatchStatus || 'VERIFIED',
        },
      }));

      if (incomingFlags.length > 0) {
        setFlags((prev) => {
          const map = new Map();
          [...incomingFlags.map((f) => ({ ...f, sessionId: data.sessionId })), ...prev].forEach((f) =>
            map.set(f.id || f.sessionId + f.ruleId + (f.timestamp || f.createdAt || ''), f)
          );
          return Array.from(map.values()).sort(
            (a, b) => new Date(b.timestamp || b.createdAt).getTime() - new Date(a.timestamp || a.createdAt).getTime()
          );
        });
      }
    });

    socket.on('session:face-status', (data: {
      sessionId: string;
      status: string;
      confidence: number;
      reason: string;
      baselinePhoto?: string;
      registeredPhoto?: string;
      liveFrame?: string;
    }) => {
      setStudents((prev) => {
        const s = prev[data.sessionId];
        if (!s) return prev;
        const isProblem = data.status === 'MISMATCH' || data.status === 'MULTIPLE_FACES';
        return {
          ...prev,
          [data.sessionId]: {
            ...s,
            faceMatchStatus: data.status,
            faceConfidence: data.confidence,
            faceReason: data.reason,
            baselinePhoto: data.baselinePhoto || s.baselinePhoto,
            registeredPhoto: data.registeredPhoto || s.registeredPhoto,
            webcamImage: data.liveFrame || s.webcamImage,
            status: isProblem && s.status !== 'completed' ? 'flagged' : s.status,
          },
        };
      });
    });

    socket.on('session:id-status', (data: {
      sessionId: string;
      status: string;
      confidence: number;
      reason: string;
      idCardPhoto?: string;
      registeredIdCard?: string;
    }) => {
      setStudents((prev) => {
        const s = prev[data.sessionId];
        if (!s) return prev;
        const isProblem = data.status === 'MISMATCH' || data.status === 'NO_ID';
        return {
          ...prev,
          [data.sessionId]: {
            ...s,
            idMatchStatus: data.status,
            idConfidence: data.confidence,
            idReason: data.reason,
            idCardPhoto: data.idCardPhoto || s.idCardPhoto,
            registeredIdCard: data.registeredIdCard || s.registeredIdCard,
            status: isProblem && s.status !== 'completed' ? 'flagged' : s.status,
          },
        };
      });
    });

    socket.on('telemetry:event', ({ sessionId, event }: { sessionId: string; event: { type: string; severity: string; timestamp: string, payload?: any } }) => {
      setStudents((prev) => {
        const s = prev[sessionId];
        if (!s) return prev;
        let newStatus = s.status;
        if (s.status === 'active' || s.status === 'warning') {
           if (event.severity === 'HIGH') newStatus = 'flagged';
           else if (event.severity === 'MEDIUM' && (s.status as string) !== 'flagged') newStatus = 'warning';
        }
        
        let platform = s.platform;
        let score = s.score;
        let maxPoints = s.maxPoints;

        if (event.type === 'daemon_heartbeat' && event.payload?.platform) platform = event.payload.platform;
        if (event.type === 'exam_submitted') {
           newStatus = 'completed';
           if (event.payload) { score = event.payload.score; maxPoints = event.payload.maxPoints; }
        }
        if (event.type === 'session_terminated') {
           newStatus = 'terminated';
        }

        return {
          ...prev,
          [sessionId]: {
            ...s,
            status: newStatus,
            platform,
            score,
            maxPoints,
            recentEvents: [{ type: event.type, severity: event.severity, ts: event.timestamp }, ...s.recentEvents].slice(0, 5),
          },
        };
      });
    });

    socket.on('telemetry:batch', ({ sessionId, events }: { sessionId: string; events: Array<{ type: string; severity: string; timestamp: string, payload?: any }> }) => {
      setStudents((prev) => {
        const s = prev[sessionId];
        if (!s) return prev;
        let newStatus = s.status;
        
        if (s.status === 'active' || s.status === 'warning') {
           const highSev = events.find((e) => e.severity === 'HIGH');
           const medSev = events.find((e) => e.severity === 'MEDIUM');
           if (highSev) newStatus = 'flagged';
           else if (medSev && (s.status as string) !== 'flagged') newStatus = 'warning';
        }

        let platform = s.platform;
        let score = s.score;
        let maxPoints = s.maxPoints;

        const heartbeat = events.find((e) => e.type === 'daemon_heartbeat' && e.payload?.platform);
        if (heartbeat) platform = heartbeat.payload.platform;

        const submitted = events.find((e) => e.type === 'exam_submitted');
        if (submitted) {
           newStatus = 'completed';
           if (submitted.payload) { score = submitted.payload.score; maxPoints = submitted.payload.maxPoints; }
        }
        const terminated = events.find((e) => e.type === 'session_terminated');
        if (terminated) {
           newStatus = 'terminated';
        }

        return {
          ...prev,
          [sessionId]: {
            ...s,
            status: newStatus,
            platform,
            score,
            maxPoints,
            recentEvents: [...events.slice(-3).reverse().map((e) => ({ type: e.type, severity: e.severity, ts: e.timestamp })), ...s.recentEvents].slice(0, 5),
          },
        };
      });
    });

    socket.on('session:flag', ({ sessionId, flag }: { sessionId: string; flag: Flag }) => {
      setFlags((prev) => {
        const nextFlag = { ...flag, sessionId, timestamp: flag.timestamp || new Date().toISOString() };
        const map = new Map();
        [nextFlag, ...prev].forEach((f) =>
          map.set(f.id || f.sessionId + f.ruleId + (f.timestamp || f.createdAt || ''), f)
        );
        return Array.from(map.values());
      });
      setStudents((prev) => {
        const s = prev[sessionId];
        if (!s) return prev;
        return { ...prev, [sessionId]: { ...s, flagCount: s.flagCount + 1, status: s.status === 'completed' ? 'completed' : flag.severity === 'HIGH' ? 'flagged' : 'warning' } };
      });
    });

    socket.on('student:webcam', ({ sessionId, image }: { sessionId: string; image: string }) => {
      setStudents((prev) => {
        const s = prev[sessionId];
        if (!s) return prev;
        return { ...prev, [sessionId]: { ...s, webcamImage: image } };
      });
    });

    socket.on('student:mic-level', ({ sessionId, volume }: { sessionId: string; volume: number }) => {
      setStudents((prev) => {
        const s = prev[sessionId];
        if (!s) return prev;
        return { ...prev, [sessionId]: { ...s, micVolume: volume } };
      });
    });

    return () => { socket.disconnect(); };
  }, [examId]);

  const [broadcastMsg, setBroadcastMsg] = useState('');

  function sendCommand(sessionId: string, command: string) {
    socketRef.current?.emit('professor:command', { sessionId, command });
  }

  function handleBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!broadcastMsg.trim()) return;
    socketRef.current?.emit('professor:broadcast', { examId, command: 'BROADCAST', message: broadcastMsg.trim() });
    setBroadcastMsg('');
    alert('Broadcast message dispatched to all student screens!');
  }



  async function handlePenalize(sessionId: string, penalty: number | 'DISQUALIFY') {
    const reason = penalty === 'DISQUALIFY' 
      ? 'Disqualify this examinee? This will set their score to 0.' 
      : `Deduct ${Math.abs(Number(penalty))} mark from this examinee's score?`;
    if (!confirm(reason)) return;
    
    try {
      const res = await api.post(`/sessions/${sessionId}/penalize`, { penalty });
      alert('Student score adjusted successfully!');
      
      setStudents(prev => {
        const s = prev[sessionId];
        if (!s) return prev;
        return {
          ...prev,
          [sessionId]: {
            ...s,
            score: res.data.newScore
          }
        };
      });
    } catch (err: any) {
      alert(err.response?.data?.error || 'Failed to apply penalty.');
    }
  }

  const studentList = Object.values(students);

  return (
    <>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div>
          <p className="page-subtitle">Real-time proctoring</p>
          <h1 className="page-title">Live Monitor</h1>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span className={`badge ${connected ? 'badge-green' : 'badge-red'}`}>
            {connected ? '● Connected' : '○ Disconnected'}
          </span>
          <button className="btn btn-outline btn-sm" onClick={() => navigate(-1)}>← Back</button>
        </div>
      </div>
      <div className="page-body">
        
        {/* Broadcast System Message */}
        <div className="card" style={{ marginBottom: 24, padding: '20px 24px', background: 'linear-gradient(135deg, #1d1d1d 0%, #171717 100%)', border: '1px solid rgba(255,255,255,0.05)' }}>
          <div className="card-title" style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>📢 Broadcast Proctor Alert</div>
          <form onSubmit={handleBroadcast} style={{ display: 'flex', gap: 12, marginTop: 8 }}>
            <input 
              type="text" 
              className="form-input" 
              placeholder="Type a custom message to broadcast to all examinees (e.g. '5 minutes remaining!')..." 
              value={broadcastMsg}
              onChange={(e) => setBroadcastMsg(e.target.value)}
              style={{ flex: 1, height: '42px' }}
            />
            <button type="submit" className="btn btn-primary" style={{ padding: '0 24px', height: '42px' }}>
              Broadcast Message
            </button>
          </form>
        </div>

        {/* Recent Flags Feed */}
        {flags.length > 0 && (
          <div className="card" style={{ marginBottom: 24, borderColor: 'var(--red-bg)' }}>
            <div className="card-title" style={{ color: 'var(--red)' }}>🚨 Flag Feed</div>
            {flags.slice(0, 5).map((f, i) => {
              const student = students[f.sessionId];
              const namePos = student ? student.studentEmail.split('@')[0] : 'Unknown';
              return (
                <div key={i} className={`alert alert-${f.severity.toLowerCase()}`} style={{ marginBottom: 8 }}>
                  <strong>[{f.severity}]</strong> {f.name} — <b>{namePos}</b> (session <code style={{ fontSize: '0.75rem' }}>{f.sessionId.slice(0, 8)}…</code>)
                </div>
              );
            })}
          </div>
        )}

        {/* Stats */}
        <div className="stat-grid" style={{ marginBottom: 24 }}>
          <div className="stat-card">
            <div className="stat-value">{studentList.length}</div>
            <div className="stat-label">Students Online</div>
          </div>
          <div className="stat-card">
            <div className="stat-value" style={{ color: 'var(--red)' }}>{studentList.filter((s) => s.status === 'flagged').length}</div>
            <div className="stat-label">Flagged Students</div>
          </div>
          <div className="stat-card">
            <div className="stat-value" style={{ color: 'var(--yellow)' }}>{studentList.filter((s) => s.status === 'warning').length}</div>
            <div className="stat-label">Warnings</div>
          </div>
          <div className="stat-card">
            <div className="stat-value" style={{ color: 'var(--green)' }}>{flags.length}</div>
            <div className="stat-label">Total Flags</div>
          </div>
        </div>

        {/* Student Grid */}
        {studentList.length === 0 ? (
          <div className="card empty-state">
            <div className="empty-icon">⏳</div>
            <p>Waiting for students to join…</p>
          </div>
        ) : (
          <div className="monitor-grid">
            {studentList.map((s) => (
              <div key={s.sessionId} className={`student-card ${s.status}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <div>
                    <div className="student-name">{s.studentEmail.split('@')[0]}</div>
                    <div className="student-email">{s.studentEmail}</div>
                  </div>
                  <span className={`badge ${
                    s.status === 'flagged' ? 'badge-red' : 
                    s.status === 'warning' ? 'badge-yellow' : 
                    s.status === 'completed' ? 'badge-green' : 
                    s.status === 'terminated' ? 'badge-red' : 
                    'badge-green'
                  }`}>
                    {s.status === 'flagged' ? '🚨 FLAGGED' : 
                     s.status === 'warning' ? '⚠️ WARN' : 
                     s.status === 'completed' ? '✓ SUBMITTED' : 
                     s.status === 'terminated' ? '🛑 DISQUALIFIED' : 
                     '✓ ONLINE'}
                  </span>
                </div>

                {/* Live Webcam Preview */}
                {(() => {
                  const isFinished = s.status === 'completed' || s.status === 'terminated';
                  return (
                    <div 
                      style={{ 
                        width: '100%', 
                        height: '140px', 
                        background: '#111', 
                        borderRadius: '8px', 
                        marginBottom: '12px', 
                        overflow: 'hidden', 
                        position: 'relative',
                        border: '1px solid var(--border)'
                      }}
                    >
                      {(s as any).webcamImage ? (
                        <img 
                          src={(s as any).webcamImage} 
                          alt="Student Last Snapshot" 
                          style={{ 
                            width: '100%', 
                            height: '100%', 
                            objectFit: 'cover', 
                            filter: isFinished ? 'grayscale(50%) opacity(80%)' : undefined 
                          }}
                        />
                      ) : (
                        <div 
                          style={{ 
                            width: '100%', 
                            height: '100%', 
                            display: 'flex', 
                            flexDirection: 'column', 
                            alignItems: 'center', 
                            justifyContent: 'center',
                            color: 'var(--text-muted)',
                            fontSize: '0.78rem',
                            gap: '6px'
                          }}
                        >
                          <span style={{ fontSize: '1.5rem' }}>📷</span>
                          <span>{isFinished ? 'Exam Ended - No Feed' : 'Camera Feed Connecting...'}</span>
                        </div>
                      )}
                      <span 
                        style={{ 
                          position: 'absolute', 
                          bottom: '8px', 
                          left: '8px', 
                          background: 'rgba(0,0,0,0.6)', 
                          backdropFilter: 'blur(4px)',
                          padding: '2px 8px', 
                          borderRadius: '999px', 
                          fontSize: '0.65rem', 
                          fontWeight: 600,
                          color: isFinished ? 'var(--text-secondary)' : (s as any).webcamImage ? 'var(--green)' : 'var(--text-muted)'
                        }}
                      >
                        {isFinished ? '■ OFFLINE' : '● LIVE'}
                      </span>
                    </div>
                  );
                })()}

                {/* Biometric Face Verification Status */}
                {(() => {
                  const hadFaceViolation = flags.some(
                    (f) => f.sessionId === s.sessionId && (f.ruleId === 'FACE_MISMATCH' || f.ruleId === 'MULTIPLE_FACES')
                  );
                  const isCurrentProblem = s.faceMatchStatus === 'MISMATCH' || s.faceMatchStatus === 'MULTIPLE_FACES';
                  const isWarn = s.faceMatchStatus === 'NO_FACE' || (!isCurrentProblem && hadFaceViolation);
                  const bg = isCurrentProblem
                    ? 'rgba(239, 68, 68, 0.12)'
                    : isWarn
                    ? 'rgba(245, 158, 11, 0.12)'
                    : 'rgba(34, 211, 165, 0.08)';
                  const border = isCurrentProblem
                    ? 'rgba(239, 68, 68, 0.4)'
                    : isWarn
                    ? 'rgba(245, 158, 11, 0.4)'
                    : 'rgba(34, 211, 165, 0.25)';
                  const color = isCurrentProblem ? 'var(--red)' : isWarn ? 'var(--yellow)' : 'var(--green)';
                  const icon =
                    s.faceMatchStatus === 'MISMATCH'
                      ? '🚨'
                      : s.faceMatchStatus === 'MULTIPLE_FACES'
                      ? '👥'
                      : s.faceMatchStatus === 'NO_FACE'
                      ? '⚠️'
                      : hadFaceViolation
                      ? '🚨'
                      : '🛡️';
                  const label =
                    s.faceMatchStatus === 'MISMATCH'
                      ? 'FACE MISMATCH'
                      : s.faceMatchStatus === 'MULTIPLE_FACES'
                      ? 'MULTIPLE FACES'
                      : s.faceMatchStatus === 'NO_FACE'
                      ? 'NO FACE DETECTED'
                      : hadFaceViolation
                      ? 'FACE FLAGGED (LIVE OK)'
                      : 'Face ID: Verified';

                  return (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                      padding: '7px 10px',
                      background: bg,
                      borderRadius: 6,
                      border: `1px solid ${border}`
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: '0.9rem' }}>{icon}</span>
                        <span style={{ fontSize: '0.74rem', fontWeight: 700, color }}>{label}</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        style={{ fontSize: '0.68rem', padding: '2px 8px', height: '22px' }}
                        onClick={() => setSelectedCompareStudent(s)}
                        title="Audit student identity, face and ID card"
                      >
                        🔍 Audit Face & ID
                      </button>
                    </div>
                  );
                })()}

                {/* Student ID Card Verification Status */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 12,
                  padding: '7px 10px',
                  background: s.idMatchStatus === 'MISMATCH' ? 'rgba(239, 68, 68, 0.12)' : s.idMatchStatus === 'NO_ID' ? 'rgba(245, 158, 11, 0.12)' : 'rgba(56, 189, 248, 0.08)',
                  borderRadius: 6,
                  border: `1px solid ${s.idMatchStatus === 'MISMATCH' ? 'rgba(239, 68, 68, 0.4)' : s.idMatchStatus === 'NO_ID' ? 'rgba(245, 158, 11, 0.4)' : 'rgba(56, 189, 248, 0.25)'}`
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: '0.9rem' }}>
                      {s.idMatchStatus === 'MISMATCH' ? '🚨' : s.idMatchStatus === 'NO_ID' ? '⚠️' : '🪪'}
                    </span>
                    <span style={{
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      color: s.idMatchStatus === 'MISMATCH' ? 'var(--red)' : s.idMatchStatus === 'NO_ID' ? 'var(--yellow)' : '#38bdf8'
                    }}>
                      {s.idMatchStatus === 'MISMATCH' ? 'ID CARD MISMATCH' : s.idMatchStatus === 'NO_ID' ? 'NO ID CARD' : 'Student ID: Verified'}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                    {s.idCardPhoto ? 'Captured' : 'On File'}
                  </span>
                </div>

                {/* Audio volume level */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, padding: '6px 10px', background: 'rgba(255,255,255,0.03)', borderRadius: 6, border: '1px solid var(--border)' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>🎙️ Volume:</span>
                  <div style={{ flex: 1, height: 6, background: '#222', borderRadius: 3, overflow: 'hidden' }}>
                    <div 
                      style={{ 
                        height: '100%', 
                        width: `${Math.min((s as any).micVolume || 0, 100)}%`, 
                        background: ((s as any).micVolume || 0) > 35 ? 'var(--red)' : ((s as any).micVolume || 0) > 15 ? 'var(--yellow)' : 'var(--green)',
                        transition: 'width 0.2s ease',
                        boxShadow: ((s as any).micVolume || 0) > 0 ? `0 0 8px ${((s as any).micVolume || 0) > 35 ? 'var(--red)' : ((s as any).micVolume || 0) > 15 ? 'var(--yellow)' : 'var(--green)'}` : 'none'
                      }} 
                    />
                  </div>
                  <span style={{ fontFamily: 'monospace', fontSize: '0.72rem', width: 32, textAlign: 'right', fontWeight: 600, color: ((s as any).micVolume || 0) > 35 ? 'var(--red)' : 'var(--text-primary)' }}>
                    {((s as any).micVolume || 0)}%
                  </span>
                </div>

                {/* Extra Session Info & Dynamic Trust Score */}
                {(() => {
                  const studentFlags = flags.filter(f => f.sessionId === s.sessionId);
                  const trust = calculateTrustScore(studentFlags);
                  const meta = getTrustLabel(trust);
                  return (
                    <div style={{ display: 'flex', gap: 12, marginBottom: 12, fontSize: '0.75rem', color: 'var(--text-muted)', flexWrap: 'wrap', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span>⏱️</span> Elapsed: {s.status === 'completed' || s.status === 'terminated' ? 'Finished' : <TimeElapsed joinedAt={s.joinedAt} />}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span>💻</span> OS: {s.platform ? <span style={{ textTransform: 'capitalize', fontWeight: 600 }}>{s.platform}</span> : <i>Detecting...</i>}
                      </div>
                      {s.score !== undefined && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--green)', fontWeight: 600 }}>
                          <span>📝</span> Score: {s.score} / {s.maxPoints || '?'}
                        </div>
                      )}
                      <div 
                        style={{ 
                          display: 'inline-flex', 
                          alignItems: 'center', 
                          gap: 4, 
                          background: meta.bg, 
                          color: meta.color, 
                          padding: '2px 8px', 
                          borderRadius: '4px',
                          fontWeight: 800,
                          fontSize: '0.7rem',
                          border: `1px solid ${meta.color}33`,
                          boxShadow: `0 0 8px ${meta.color}11`
                        }}
                        title={`Exam Integrity Rating: ${trust}/100`}
                      >
                        🛡️ Trust: {trust}% ({meta.label})
                      </div>
                    </div>
                  );
                })()}

                {/* Recent Flags */}
                {(() => {
                  const studentFlags = flags.filter(f => f.sessionId === s.sessionId);
                  if (studentFlags.length > 0) {
                    return (
                      <div style={{ marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--red)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          Breached Rules Info
                        </div>
                        {studentFlags.map((f, i) => (
                          <div key={i} style={{ fontSize: '0.8rem', color: 'var(--text)', background: 'var(--red-bg)', padding: '4px 8px', borderRadius: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>🚩</span> {f.name}
                          </div>
                        ))}
                      </div>
                    );
                  }
                  return null;
                })()}

                <div className="event-feed">
                  {s.recentEvents.length === 0 ? (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>No events yet</span>
                  ) : (
                    s.recentEvents.map((ev, i) => (
                      <div key={i} className="event-item">
                        <span className={`event-type ${ev.severity}`}>[{ev.severity}]</span>
                        <span>{ev.type}</span>
                      </div>
                    ))
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6, marginTop: 12, flexDirection: 'column' }}>
                  <button className="btn btn-primary btn-sm" style={{ width: '100%' }} onClick={() => navigate(`/reports/${s.sessionId}`)}>
                    📄 View Full Report
                  </button>
                  
                  {s.status === 'completed' || s.status === 'terminated' ? (
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <button 
                        className="btn btn-outline btn-sm" 
                        style={{ flex: 1, borderColor: 'rgba(245, 158, 11, 0.4)', color: 'var(--yellow)', fontSize: '0.78rem' }} 
                        onClick={() => handlePenalize(s.sessionId, -1)}
                      >
                        ⚠️ Deduct 1 Mark
                      </button>
                      <button 
                        className="btn btn-outline btn-sm" 
                        style={{ flex: 1, borderColor: 'rgba(239, 68, 68, 0.4)', color: 'var(--red)', fontSize: '0.78rem' }} 
                        onClick={() => handlePenalize(s.sessionId, 'DISQUALIFY')}
                      >
                        🚫 Disqualify
                      </button>
                    </div>
                  ) : (
                    <>
                      <button className="btn btn-outline btn-sm" style={{ width: '100%' }} onClick={() => sendCommand(s.sessionId, 'WARN')}>
                        ⚠️ Warn
                      </button>
                      
                      <button className="btn btn-danger btn-sm" style={{ width: '100%' }} onClick={() => sendCommand(s.sessionId, 'FORCE_SUBMIT')}>
                        🛑 Force Submit Exam
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Side-by-Side Face & ID Card Biometric Comparison Modal */}
      {selectedCompareStudent && (
        <div className="modal-overlay" onClick={() => setSelectedCompareStudent(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '800px', width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-header">
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Biometric & ID Card Audit
                </span>
                <h3 className="modal-title" style={{ marginTop: '2px', fontSize: '1.25rem' }}>
                  👤 Examinee: {selectedCompareStudent.studentEmail}
                </h3>
              </div>
              <button className="modal-close" onClick={() => setSelectedCompareStudent(null)}>×</button>
            </div>

            {/* Section 1: Face Biometrics (Registered vs Check-In vs Real-Time) */}
            <div style={{ marginTop: '16px', marginBottom: '8px', fontSize: '0.85rem', fontWeight: 700, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>📸</span> Biometric Facial Verification
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: '14px',
              marginBottom: '12px'
            }}>
              {/* Registered Signup Profile Photo */}
              <div style={{ background: '#111', borderRadius: '8px', padding: '12px', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#38bdf8', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  🎓 Registered Signup Photo
                </div>
                <div style={{ width: '100%', height: '160px', background: '#0a0a0a', borderRadius: '6px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.05)' }}>
                  {selectedCompareStudent.registeredPhoto ? (
                    <img
                      src={selectedCompareStudent.registeredPhoto}
                      alt="Registered Student Profile"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)', fontSize: '0.8rem', textAlign: 'center', padding: '12px' }}>
                      No registered signup photo on file
                    </div>
                  )}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '8px' }}>
                  Ground-truth identity from registration
                </div>
              </div>

              {/* Baseline Check-in Photo */}
              <div style={{ background: '#111', borderRadius: '8px', padding: '12px', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--green)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  📸 Exam Check-In Photo
                </div>
                <div style={{ width: '100%', height: '160px', background: '#0a0a0a', borderRadius: '6px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.05)' }}>
                  {selectedCompareStudent.baselinePhoto ? (
                    <img
                      src={selectedCompareStudent.baselinePhoto}
                      alt="Baseline Identity Check-In"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)', fontSize: '0.8rem', textAlign: 'center', padding: '12px' }}>
                      No check-in photo on file
                    </div>
                  )}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '8px' }}>
                  Captured at: {new Date(selectedCompareStudent.joinedAt).toLocaleTimeString()}
                </div>
              </div>

              {/* Latest Live Exam Feed */}
              <div style={{ background: '#111', borderRadius: '8px', padding: '12px', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: selectedCompareStudent.faceMatchStatus === 'MISMATCH' ? 'var(--red)' : 'var(--accent)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  📹 Real-Time Live Feed
                </div>
                <div style={{ width: '100%', height: '160px', background: '#0a0a0a', borderRadius: '6px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.05)' }}>
                  {selectedCompareStudent.webcamImage ? (
                    <img
                      src={selectedCompareStudent.webcamImage}
                      alt="Live Camera Snapshot"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      Waiting for webcam feed...
                    </div>
                  )}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '8px' }}>
                  Biometric Status: <b style={{ color: selectedCompareStudent.faceMatchStatus === 'MISMATCH' ? 'var(--red)' : 'var(--green)' }}>{selectedCompareStudent.faceMatchStatus || 'VERIFIED'}</b>
                </div>
              </div>
            </div>

            {/* Face analysis details banner */}
            {(() => {
              const sessionFaceFlags = flags.filter(
                (f) => f.sessionId === selectedCompareStudent.sessionId && (f.ruleId === 'FACE_MISMATCH' || f.ruleId === 'MULTIPLE_FACES')
              );
              const isCurrentMismatch = selectedCompareStudent.faceMatchStatus === 'MISMATCH';
              const hadHistoricalMismatch = sessionFaceFlags.length > 0;
              const isAlert = isCurrentMismatch || hadHistoricalMismatch;
              return (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  marginBottom: '20px',
                  background: isAlert ? 'rgba(239, 68, 68, 0.08)' : 'rgba(34, 211, 165, 0.06)',
                  border: `1px solid ${isAlert ? 'rgba(239, 68, 68, 0.3)' : 'rgba(34, 211, 165, 0.2)'}`,
                  fontSize: '0.82rem'
                }}>
                  <div style={{ fontWeight: 700, color: isAlert ? 'var(--red)' : 'var(--green)', marginBottom: '2px' }}>
                    {isCurrentMismatch
                      ? '🚨 Impersonation Discrepancy Detected'
                      : hadHistoricalMismatch
                      ? `🚨 Past Face Impersonation Flagged (${sessionFaceFlags.length}x) — Live Feed Now Matches`
                      : '✓ Examinee Face Match Confirmed'}
                  </div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>
                    {!isCurrentMismatch && hadHistoricalMismatch
                      ? sessionFaceFlags[0]?.name || 'A different person was detected at check-in or earlier in this session.'
                      : selectedCompareStudent.faceReason || (isCurrentMismatch
                        ? 'Examinee in camera does not match the registered baseline check-in identity.'
                        : 'Examinee identity matches the registered photo with high confidence.')}
                  </div>
                </div>
              );
            })()}

            {/* Section 2: Student ID Card Verification */}
            <div style={{ marginBottom: '8px', fontSize: '0.85rem', fontWeight: 700, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>🪪</span> Institutional Student ID Card Audit
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '14px',
              marginBottom: '12px'
            }}>
              {/* Registered ID Card */}
              <div style={{ background: '#111', borderRadius: '8px', padding: '12px', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#38bdf8', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  📋 Registered ID Card (On Record)
                </div>
                <div style={{ width: '100%', height: '160px', background: '#0a0a0a', borderRadius: '6px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {selectedCompareStudent.registeredIdCard ? (
                    <img
                      src={selectedCompareStudent.registeredIdCard}
                      alt="Registered ID Card"
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                    />
                  ) : (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.78rem', textAlign: 'center', padding: '12px' }}>
                      No registered ID card on file
                    </div>
                  )}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '8px' }}>
                  Institutional student credential provided during registration
                </div>
              </div>

              {/* Presented ID Card at Check-in */}
              <div style={{ background: '#111', borderRadius: '8px', padding: '12px', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: selectedCompareStudent.idMatchStatus === 'MISMATCH' ? 'var(--red)' : '#34d399', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  🪪 Exam Check-In ID Card Scan
                </div>
                <div style={{ width: '100%', height: '160px', background: '#0a0a0a', borderRadius: '6px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {selectedCompareStudent.idCardPhoto ? (
                    <img
                      src={selectedCompareStudent.idCardPhoto}
                      alt="Check-in ID Card"
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                    />
                  ) : (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.78rem', textAlign: 'center', padding: '12px' }}>
                      No ID card scanned during check-in
                    </div>
                  )}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '8px' }}>
                  Scanned live by examinee prior to exam start
                </div>
              </div>
            </div>

            {/* ID Card analysis details banner */}
            <div style={{
              padding: '10px 14px',
              borderRadius: '8px',
              marginBottom: '20px',
              background: selectedCompareStudent.idMatchStatus === 'MISMATCH'
                ? 'rgba(239, 68, 68, 0.08)'
                : selectedCompareStudent.idMatchStatus === 'NOT_DETECTED'
                ? 'rgba(245, 158, 11, 0.08)'
                : 'rgba(56, 189, 248, 0.08)',
              border: `1px solid ${
                selectedCompareStudent.idMatchStatus === 'MISMATCH'
                  ? 'rgba(239, 68, 68, 0.3)'
                  : selectedCompareStudent.idMatchStatus === 'NOT_DETECTED'
                  ? 'rgba(245, 158, 11, 0.3)'
                  : 'rgba(56, 189, 248, 0.25)'
              }`,
              fontSize: '0.82rem'
            }}>
              <div style={{
                fontWeight: 700,
                color: selectedCompareStudent.idMatchStatus === 'MISMATCH'
                  ? 'var(--red)'
                  : selectedCompareStudent.idMatchStatus === 'NOT_DETECTED'
                  ? '#f59e0b'
                  : '#38bdf8',
                marginBottom: '2px'
              }}>
                {selectedCompareStudent.idMatchStatus === 'MISMATCH'
                  ? '🚨 ID Card Discrepancy Flagged'
                  : selectedCompareStudent.idMatchStatus === 'NOT_DETECTED'
                  ? '⚠️ No ID Card Presented'
                  : '✓ Student ID Card Verified'}
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>
                {selectedCompareStudent.idReason || (selectedCompareStudent.idMatchStatus === 'MISMATCH'
                  ? 'The ID card presented during check-in does not match the registered institution credentials.'
                  : selectedCompareStudent.idMatchStatus === 'NOT_DETECTED'
                  ? 'No valid ID card was captured at check-in.'
                  : 'Student ID card matched against registration records with high confidence.')}
              </div>
            </div>

            {/* Action buttons */}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                className="btn btn-outline btn-sm"
                onClick={() => {
                  sendCommand(selectedCompareStudent.sessionId, 'WARN');
                  alert('Proctor warning dispatched to examinee window.');
                }}
              >
                ⚠️ Send Warning to Student
              </button>
              <button
                className="btn btn-danger btn-sm"
                onClick={() => {
                  if (confirm('Force submit and terminate this student’s exam session?')) {
                    sendCommand(selectedCompareStudent.sessionId, 'FORCE_SUBMIT');
                    setSelectedCompareStudent(null);
                  }
                }}
              >
                🛑 Force Terminate Exam
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => setSelectedCompareStudent(null)}
              >
                Close Audit
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

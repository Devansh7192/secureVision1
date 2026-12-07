import { useAuth } from '../contexts/AuthContext';
import { useState, useRef, useEffect } from 'react';
import api from '../lib/api';

export default function LoginPage() {
  const { loginWithToken } = useAuth();
  const [isSignUp, setIsSignUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Form fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'STUDENT' | 'PROFESSOR'>('STUDENT');
  const [facePhoto, setFacePhoto] = useState<string | null>(null);
  const [idCardPhoto, setIdCardPhoto] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<'face' | 'id' | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  async function startCamera(target: 'face' | 'id') {
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 320, height: 240, facingMode: 'user' },
      });
      streamRef.current = stream;
      setCameraTarget(target);
      setError('');
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch (err: any) {
      console.warn('Camera access error:', err);
      setError('Could not access camera. You may upload an image file instead.');
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraTarget(null);
  }

  function capturePhoto() {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 320;
    canvas.height = videoRef.current.videoHeight || 240;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', 0.85);
      if (cameraTarget === 'id') {
        setIdCardPhoto(photo);
      } else {
        setFacePhoto(photo);
      }
      stopCamera();
      setError('');
    }
  }

  function handleFaceUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      setFacePhoto(event.target?.result as string);
      stopCamera();
      setError('');
    };
    reader.readAsDataURL(file);
  }

  function handleIdUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      setIdCardPhoto(event.target?.result as string);
      stopCamera();
      setError('');
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email || !password || (isSignUp && !name)) {
      setError('Please fill in all fields.');
      return;
    }

    if (isSignUp && role === 'STUDENT') {
      if (!facePhoto) {
        setError('Please capture or upload your face photo to complete student biometric registration.');
        return;
      }
      if (!idCardPhoto) {
        setError('Please capture or upload your student ID card to complete registration.');
        return;
      }
    }

    setLoading(true);
    setError('');

    try {
      if (isSignUp) {
        // Register with face and ID card photo
        const res = await api.post('/auth/register', {
          name,
          email,
          password,
          role,
          facePhoto: role === 'STUDENT' ? facePhoto : undefined,
          idCardPhoto: role === 'STUDENT' ? idCardPhoto : undefined,
        });
        loginWithToken(res.data.token, res.data.user);
      } else {
        // Login
        const res = await api.post('/auth/login', {
          email,
          password,
        });
        loginWithToken(res.data.token, res.data.user);
      }
      
      // Hard redirect to clear cache and load portal matching role
      window.location.href = '/';
    } catch (e: any) {
      setError(e.response?.data?.error || 'Authentication failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  }

  // Fallback demo logins to make local development super convenient
  async function handleDemoLogin(roleType: 'STUDENT' | 'PROFESSOR') {
    setLoading(true);
    setError('');
    const demoTokenMap = {
      STUDENT: 'demo-student-token',
      PROFESSOR: 'demo-professor-token',
    };
    try {
      const res = await api.post('/auth/google', {
        id_token: demoTokenMap[roleType],
      });
      loginWithToken(res.data.token, res.data.user);
      window.location.href = '/';
    } catch (e: any) {
      setError(e.response?.data?.error || 'Demo login failed. Is the backend running?');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card" style={{ maxWidth: '440px', padding: '40px 32px' }}>
        <div className="logo-icon" style={{ fontSize: '3.5rem', marginBottom: '8px' }}>🛡️</div>
        <h1 style={{ marginBottom: '4px', letterSpacing: '-0.02em' }}>secureVision</h1>
        <p style={{ fontSize: '0.9rem', marginBottom: '24px', color: 'var(--text-secondary)' }}>
          {isSignUp 
            ? 'Create a secure account for your institution' 
            : 'Secure examination portal for educational institutions'}
        </p>

        {error && (
          <div className="alert alert-high" style={{ textAlign: 'left', fontSize: '0.85rem', marginBottom: '16px' }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ textAlign: 'left' }}>
          {isSignUp && (
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <input 
                type="text" 
                className="form-input" 
                placeholder="Enter your full name" 
                value={name} 
                onChange={(e) => setName(e.target.value)} 
                required 
              />
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input 
              type="email" 
              className="form-input" 
              placeholder="e.g. name@university.edu" 
              value={email} 
              onChange={(e) => setEmail(e.target.value)} 
              required 
            />
          </div>

          <div className="form-group" style={{ marginBottom: isSignUp ? '20px' : '28px' }}>
            <label className="form-label">Password</label>
            <input 
              type="password" 
              className="form-input" 
              placeholder="Min. 6 characters" 
              value={password} 
              onChange={(e) => setPassword(e.target.value)} 
              required 
            />
          </div>

          {isSignUp && (
            <div className="form-group" style={{ marginBottom: '20px' }}>
              <label className="form-label">Select Account Type</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className={`btn ${role === 'STUDENT' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setRole('STUDENT')}
                >
                  👨‍🎓 Student
                </button>
                <button
                  type="button"
                  className={`btn ${role === 'PROFESSOR' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => { setRole('PROFESSOR'); stopCamera(); }}
                >
                  👩‍🏫 Professor
                </button>
              </div>
            </div>
          )}

          {isSignUp && role === 'STUDENT' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '24px' }}>
              {/* 1. Face Registration Card */}
              <div style={{ background: 'rgba(255,255,255,0.03)', padding: '16px', borderRadius: '12px', border: '1px solid var(--border)' }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ fontWeight: 600 }}>📸 1. Student Face Photo</span>
                  <span style={{ fontSize: '0.72rem', color: facePhoto ? '#22c55e' : '#f59e0b', fontWeight: 600 }}>
                    {facePhoto ? '✅ Verified' : '⚠️ Required'}
                  </span>
                </label>
                <p style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginBottom: '12px', lineHeight: '1.4' }}>
                  Reference biometric portrait compared during live exam proctoring.
                </p>

                {facePhoto ? (
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ position: 'relative', display: 'inline-block', borderRadius: '10px', overflow: 'hidden', border: '2px solid #22c55e', boxShadow: '0 0 12px rgba(34, 197, 94, 0.2)' }}>
                      <img src={facePhoto} alt="Registered Face" style={{ width: '150px', height: '112px', objectFit: 'cover', display: 'block' }} />
                      <div style={{ position: 'absolute', bottom: '4px', right: '4px', background: 'rgba(0,0,0,0.75)', borderRadius: '999px', padding: '1px 6px', fontSize: '0.62rem', color: '#22c55e', fontWeight: 700 }}>
                        ✓ Registered
                      </div>
                    </div>
                    <div style={{ marginTop: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        style={{ fontSize: '0.75rem', padding: '4px 10px' }}
                        onClick={() => { setFacePhoto(null); startCamera('face'); }}
                      >
                        🔄 Retake Face
                      </button>
                    </div>
                  </div>
                ) : cameraTarget === 'face' ? (
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ position: 'relative', width: '220px', height: '165px', margin: '0 auto', borderRadius: '12px', overflow: 'hidden', background: '#000', border: '2px dashed var(--accent)' }}>
                      <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
                      <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: '90px', height: '120px', border: '2px dashed rgba(56, 189, 248, 0.85)', borderRadius: '50%', pointerEvents: 'none' }} />
                    </div>
                    <div style={{ marginTop: '10px', display: 'flex', gap: '8px', justifyContent: 'center' }}>
                      <button type="button" className="btn btn-primary btn-sm" onClick={capturePhoto}>
                        📸 Snap Face
                      </button>
                      <button type="button" className="btn btn-outline btn-sm" onClick={stopCamera}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: '10px', border: '1px dashed var(--border)', borderRadius: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ width: '100%', justifyContent: 'center', marginBottom: '6px', fontSize: '0.78rem' }}
                      onClick={() => startCamera('face')}
                    >
                      📷 Open Camera & Snap Face
                    </button>
                    <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer', fontSize: '0.72rem', width: '100%', justifyContent: 'center' }}>
                      📁 Upload Face Photo
                      <input type="file" accept="image/*" onChange={handleFaceUpload} style={{ display: 'none' }} />
                    </label>
                  </div>
                )}
              </div>

              {/* 2. Student ID Card Registration Card */}
              <div style={{ background: 'rgba(255,255,255,0.03)', padding: '16px', borderRadius: '12px', border: '1px solid var(--border)' }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ fontWeight: 600 }}>🪪 2. Student ID Card</span>
                  <span style={{ fontSize: '0.72rem', color: idCardPhoto ? '#38bdf8' : '#f59e0b', fontWeight: 600 }}>
                    {idCardPhoto ? '✅ Verified' : '⚠️ Required'}
                  </span>
                </label>
                <p style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginBottom: '12px', lineHeight: '1.4' }}>
                  Institutional student ID card verified against examinee when entering tests.
                </p>

                {idCardPhoto ? (
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ position: 'relative', display: 'inline-block', borderRadius: '10px', overflow: 'hidden', border: '2px solid #38bdf8', boxShadow: '0 0 12px rgba(56, 189, 248, 0.2)' }}>
                      <img src={idCardPhoto} alt="Registered Student ID Card" style={{ width: '170px', height: '110px', objectFit: 'cover', display: 'block' }} />
                      <div style={{ position: 'absolute', bottom: '4px', right: '4px', background: 'rgba(0,0,0,0.75)', borderRadius: '999px', padding: '1px 6px', fontSize: '0.62rem', color: '#38bdf8', fontWeight: 700 }}>
                        ✓ ID Saved
                      </div>
                    </div>
                    <div style={{ marginTop: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        style={{ fontSize: '0.75rem', padding: '4px 10px' }}
                        onClick={() => { setIdCardPhoto(null); startCamera('id'); }}
                      >
                        🔄 Retake ID Card
                      </button>
                    </div>
                  </div>
                ) : cameraTarget === 'id' ? (
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ position: 'relative', width: '240px', height: '165px', margin: '0 auto', borderRadius: '12px', overflow: 'hidden', background: '#000', border: '2px dashed #38bdf8' }}>
                      <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      {/* Rectangular card outline guide */}
                      <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: '180px', height: '115px', border: '2px dashed rgba(56, 189, 248, 0.9)', borderRadius: '8px', pointerEvents: 'none' }} />
                    </div>
                    <div style={{ marginTop: '10px', display: 'flex', gap: '8px', justifyContent: 'center' }}>
                      <button type="button" className="btn btn-primary btn-sm" onClick={capturePhoto}>
                        🪪 Snap ID Card
                      </button>
                      <button type="button" className="btn btn-outline btn-sm" onClick={stopCamera}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: '10px', border: '1px dashed var(--border)', borderRadius: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ width: '100%', justifyContent: 'center', marginBottom: '6px', fontSize: '0.78rem' }}
                      onClick={() => startCamera('id')}
                    >
                      📷 Open Camera & Snap ID Card
                    </button>
                    <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer', fontSize: '0.72rem', width: '100%', justifyContent: 'center' }}>
                      📁 Upload ID Card Image
                      <input type="file" accept="image/*" onChange={handleIdUpload} style={{ display: 'none' }} />
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}

          <button 
            type="submit" 
            className="btn btn-primary" 
            style={{ width: '100%', justifyContent: 'center', padding: '12px', fontSize: '0.95rem' }} 
            disabled={loading}
          >
            {loading ? <span className="spinner" /> : (isSignUp ? 'Sign Up' : 'Sign In')}
          </button>
        </form>

        <div style={{ marginTop: '20px', fontSize: '0.85rem' }}>
          <span style={{ color: 'var(--text-secondary)' }}>
            {isSignUp ? 'Already have an account? ' : "Don't have an account yet? "}
          </span>
          <button 
            type="button" 
            style={{ background: 'none', border: 'none', color: 'var(--accent)', fontWeight: '600', cursor: 'pointer', textDecoration: 'underline' }}
            onClick={() => { setIsSignUp(!isSignUp); setError(''); }}
          >
            {isSignUp ? 'Sign In' : 'Sign Up'}
          </button>
        </div>

        {/* Demo login bypass fallback */}
        <div style={{ marginTop: '24px', borderTop: '1px solid var(--border)', paddingTop: '20px' }}>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>
            ⚡ Fast Developer Demo Entry:
          </p>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button 
              type="button" 
              className="btn btn-outline btn-sm" 
              style={{ flex: 1, justifyContent: 'center', fontSize: '0.75rem', padding: '6px' }}
              onClick={() => handleDemoLogin('STUDENT')}
            >
              Demo Student
            </button>
            <button 
              type="button" 
              className="btn btn-outline btn-sm" 
              style={{ flex: 1, justifyContent: 'center', fontSize: '0.75rem', padding: '6px' }}
              onClick={() => handleDemoLogin('PROFESSOR')}
            >
              Demo Professor
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
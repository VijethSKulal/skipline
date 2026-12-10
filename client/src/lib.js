import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

export async function api(path, body, method = body ? 'POST' : 'GET') {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Something went wrong. Please try again.'), { status: res.status });
  return data;
}

/**
 * Load data and keep it fresh. It reloads when the server says the queue changed, after a
 * dropped connection comes back, and every 30 seconds so wait times count down.
 */
export function useLive(path, code) {
  const [state, setState] = useState({ data: null, error: null });
  const [online, setOnline] = useState(true);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const data = await api(path);
      if (request === latest.current) setState({ data, error: null });
    } catch (error) {
      if (request === latest.current) setState((old) => ({ ...old, error }));
    }
  }, [path]);

  useEffect(() => {
    setState({ data: null, error: null });
    reload();
    const timer = setInterval(reload, 30_000);
    return () => clearInterval(timer);
  }, [reload]);

  useEffect(() => {
    if (!code) return;
    const socket = io();
    socket.on('connect', () => {
      setOnline(true);
      socket.emit('watch', code);
      reload();
    });
    socket.on('disconnect', () => setOnline(false));
    socket.on('connect_error', () => setOnline(false));
    socket.on('changed', reload);
    return () => socket.close();
  }, [code, reload]);

  return { ...state, online, reload };
}

export function useTitle(title) {
  useEffect(() => { document.title = title; }, [title]);
}

export function duration(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} hr${rest ? ` ${rest} min` : ''}`;
}

/** "about 12 min", or "less than a minute" */
export function roughly(seconds) {
  return seconds < 30 ? 'less than a minute' : `about ${duration(seconds)}`;
}

export function hourLabel(hour) {
  return `${hour % 12 || 12} ${hour < 12 ? 'am' : 'pm'}`;
}

// Browsers only allow sound after a tap, so unlockSound() is called from button presses.
let audio;
export function unlockSound() {
  audio ??= new AudioContext();
  audio.resume();
}

export function chime() {
  if (audio?.state !== 'running') return;
  [660, 880, 1100].forEach((pitch, i) => {
    const start = audio.currentTime + i * 0.22;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.25, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.4);
  });
}

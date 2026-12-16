/*
 * The few OS services viture-pose-helper needs (clocks, sleep, a mutex and a
 * condition variable, threads, atomics, the JSON output handle), for macOS
 * (POSIX) and Windows (Win32; MSVC or MinGW-w64), so main.c reads the same on both.
 */
#ifndef VOW_COMPAT_H
#define VOW_COMPAT_H

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

#ifdef _WIN32

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <fcntl.h>
#include <io.h>
#include <process.h>

/* ---- clocks and sleep ---- */

static inline double vow_epoch_ms(void)
{
    FILETIME ft;
    GetSystemTimePreciseAsFileTime(&ft);
    uint64_t t = ((uint64_t)ft.dwHighDateTime << 32) | ft.dwLowDateTime; /* 100 ns since 1601 */
    return (double)(t - 116444736000000000ULL) / 10000.0;
}

static inline double vow_mono_s(void)
{
    static LARGE_INTEGER freq;
    LARGE_INTEGER now;
    if (!freq.QuadPart) QueryPerformanceFrequency(&freq);
    QueryPerformanceCounter(&now);
    return (double)now.QuadPart / (double)freq.QuadPart;
}

/* Sleep() is coarse (~1 ms with timeBeginPeriod, up to 15.6 ms without): spin the last bit. */
static inline void vow_sleep_s(double s)
{
    if (s <= 0) return;
    double end = vow_mono_s() + s;
    if (s > 0.002) Sleep((DWORD)((s - 0.0015) * 1000.0));
    while (vow_mono_s() < end) YieldProcessor();
}

/* ---- mutex, condition variable, threads ---- */

typedef SRWLOCK vow_mutex_t;
typedef CONDITION_VARIABLE vow_cond_t;
#define VOW_MUTEX_INIT SRWLOCK_INIT
#define VOW_COND_INIT CONDITION_VARIABLE_INIT
static inline void vow_mutex_lock(vow_mutex_t *m) { AcquireSRWLockExclusive(m); }
static inline void vow_mutex_unlock(vow_mutex_t *m) { ReleaseSRWLockExclusive(m); }
static inline void vow_cond_signal(vow_cond_t *c) { WakeConditionVariable(c); }
/* Wait up to `timeout_s`; 1 if it timed out. */
static inline int vow_cond_wait_s(vow_cond_t *c, vow_mutex_t *m, double timeout_s)
{
    DWORD ms = timeout_s <= 0 ? 0 : (DWORD)(timeout_s * 1000.0 + 0.999);
    return SleepConditionVariableSRW(c, m, ms, 0) ? 0 : 1;
}

typedef HANDLE vow_thread_t;
typedef struct { void *(*fn)(void *); void *arg; } vow_thread_start_t;
static unsigned __stdcall vow_thread_tramp(void *p)
{
    vow_thread_start_t s = *(vow_thread_start_t *)p;
    free(p);
    s.fn(s.arg);
    return 0;
}
/* 0 on success, like pthread_create. */
static inline int vow_thread_start(vow_thread_t *t, void *(*fn)(void *), void *arg)
{
    vow_thread_start_t *s = (vow_thread_start_t *)malloc(sizeof *s);
    if (!s) return -1;
    s->fn = fn;
    s->arg = arg;
    uintptr_t h = _beginthreadex(NULL, 0, vow_thread_tramp, s, 0, NULL);
    if (!h) {
        free(s);
        return -1;
    }
    *t = (HANDLE)h;
    return 0;
}
static inline void vow_thread_join(vow_thread_t t)
{
    WaitForSingleObject(t, INFINITE);
    CloseHandle(t);
}
static inline void vow_thread_detach(vow_thread_t t) { CloseHandle(t); }

/* ---- atomics (MSVC's <stdatomic.h> needs /experimental:c11atomics; Interlocked works everywhere) ---- */

typedef volatile LONG vow_atomic_int;
static inline int vow_atomic_load(vow_atomic_int *p) { return (int)InterlockedCompareExchange(p, 0, 0); }
static inline void vow_atomic_store(vow_atomic_int *p, int v) { InterlockedExchange(p, (LONG)v); }
static inline int vow_atomic_exchange(vow_atomic_int *p, int v) { return (int)InterlockedExchange(p, (LONG)v); }

/* ---- the JSON output: a private duplicate of stdout, binary (no \r\n) ---- */

#define VOW_STDOUT_FD 1
#define VOW_STDERR_FD 2
static inline int vow_dup(int fd) { return _dup(fd); }
static inline int vow_dup2(int fd, int to) { return _dup2(fd, to); }
static inline void vow_private_fd(int fd) { _setmode(fd, _O_BINARY); }
static inline long vow_write(int fd, const char *buf, size_t len) { return (long)_write(fd, buf, (unsigned)len); }
static inline void vow_close(int fd) { _close(fd); }

#else /* POSIX (macOS) */

#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdatomic.h>
#include <time.h>
#include <unistd.h>

static inline double vow_epoch_ms(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_REALTIME, &ts);
    return (double)ts.tv_sec * 1000.0 + (double)ts.tv_nsec / 1e6;
}

static inline double vow_mono_s(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec + (double)ts.tv_nsec / 1e9;
}

static inline void vow_sleep_s(double s)
{
    if (s <= 0) return;
    struct timespec ts;
    ts.tv_sec = (time_t)s;
    ts.tv_nsec = (long)((s - (double)ts.tv_sec) * 1e9);
    nanosleep(&ts, NULL); /* a signal cuts it short: the caller checks g_stop */
}

typedef pthread_mutex_t vow_mutex_t;
typedef pthread_cond_t vow_cond_t;
#define VOW_MUTEX_INIT PTHREAD_MUTEX_INITIALIZER
#define VOW_COND_INIT PTHREAD_COND_INITIALIZER
static inline void vow_mutex_lock(vow_mutex_t *m) { pthread_mutex_lock(m); }
static inline void vow_mutex_unlock(vow_mutex_t *m) { pthread_mutex_unlock(m); }
static inline void vow_cond_signal(vow_cond_t *c) { pthread_cond_signal(c); }
static inline int vow_cond_wait_s(vow_cond_t *c, vow_mutex_t *m, double timeout_s)
{
    struct timespec deadline;
    clock_gettime(CLOCK_REALTIME, &deadline);
    long ns = deadline.tv_nsec + (long)(timeout_s * 1e9);
    deadline.tv_sec += ns / 1000000000L;
    deadline.tv_nsec = ns % 1000000000L;
    return pthread_cond_timedwait(c, m, &deadline) == ETIMEDOUT;
}

typedef pthread_t vow_thread_t;
static inline int vow_thread_start(vow_thread_t *t, void *(*fn)(void *), void *arg) { return pthread_create(t, NULL, fn, arg); }
static inline void vow_thread_join(vow_thread_t t) { pthread_join(t, NULL); }
static inline void vow_thread_detach(vow_thread_t t) { pthread_detach(t); }

typedef atomic_int vow_atomic_int;
static inline int vow_atomic_load(vow_atomic_int *p) { return atomic_load(p); }
static inline void vow_atomic_store(vow_atomic_int *p, int v) { atomic_store(p, v); }
static inline int vow_atomic_exchange(vow_atomic_int *p, int v) { return atomic_exchange(p, v); }

#define VOW_STDOUT_FD STDOUT_FILENO
#define VOW_STDERR_FD STDERR_FILENO
static inline int vow_dup(int fd) { return dup(fd); }
static inline int vow_dup2(int fd, int to) { return dup2(fd, to); }
static inline void vow_private_fd(int fd) { fcntl(fd, F_SETFD, FD_CLOEXEC); }
static inline long vow_write(int fd, const char *buf, size_t len) { return (long)write(fd, buf, len); }
static inline void vow_close(int fd) { close(fd); }

#endif

#endif

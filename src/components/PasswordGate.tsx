import { useEffect, useRef, useState, type ReactNode } from 'react'
import { audioEngine } from '../lib/audio'

/**
 * 前端访问密码门（用户 2026-11-30 要求给线上链接加访问密码）。
 *
 * 边界说明：这是前端校验，能挡住随手点开链接的人，但懂技术的人翻源码/绕过 JS
 * 仍可看到内容，不是真正的服务端鉴权。密码不以明文存源码，只存 SHA-256 哈希；
 * 解锁标记写 sessionStorage —— 同一标签页内刷新不用重输，关掉标签页后失效。
 */
const PASSWORD_HASH = '5da63b0566eaf2ae194f6d160fee50a234695257ba050587608e3f12b4652603'
const STORAGE_KEY = 'ct_unlocked'

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function isUnlocked(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export default function PasswordGate({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState<boolean>(isUnlocked)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!unlocked) inputRef.current?.focus()
  }, [unlocked])

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (checking || !value) return
    // 用户手势的同步阶段先建立音频播放许可（任何 await 之前），
    // 否则异步校验密码耗尽 transient activation，进入后音乐会被自动播放策略拦截。
    audioEngine.unlockGesture()
    setChecking(true)
    setError('')
    try {
      const hash = await sha256(value)
      if (hash === PASSWORD_HASH) {
        try {
          sessionStorage.setItem(STORAGE_KEY, '1')
        } catch {
          /* 隐私模式下写入失败也不影响本次解锁 */
        }
        setUnlocked(true)
      } else {
        setError('密码不对，再试一次')
        setValue('')
        inputRef.current?.focus()
      }
    } catch {
      setError('校验失败，请刷新重试')
    } finally {
      setChecking(false)
    }
  }

  if (unlocked) return <>{children}</>

  return (
    <div className="gate">
      <div className="gate-card">
        <div className="gate-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="10" width="16" height="11" rx="2.5" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            <circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
          </svg>
        </div>
        <h1 className="gate-title">璀璨圣诞树</h1>
        <p className="gate-sub">请输入访问密码</p>
        <form className="gate-form" onSubmit={submit}>
          <input
            ref={inputRef}
            className={'gate-input' + (error ? ' shake' : '')}
            type="password"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="访问密码"
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              if (error) setError('')
            }}
            aria-label="访问密码"
          />
          <button className="gate-btn" type="submit" disabled={checking || !value}>
            {checking ? '校验中…' : '进入'}
          </button>
        </form>
        {error && <div className="gate-error" role="alert">{error}</div>}
      </div>
    </div>
  )
}

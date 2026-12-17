import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Building2, Check, Copy, RefreshCw, Search, UserPlus, X } from 'lucide-react'
import { CustomSelect } from '@/components/ui'
import { notify } from '@/lib/notify'
import { focusFormField } from '@/lib/focusField'
import { createUser, fetchProjects } from '@/services'
import { ROLE_LABELS, type Profile, type Project, type Role } from '@/types'
import { Field, FormModal } from './FormModal'

const ROLES = Object.keys(ROLE_LABELS) as Role[]
const MIN_PASSWORD = 8
// No look-alike characters (0/O, 1/l/I) so the password survives being read out or retyped
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'

function generatePassword(length = 12) {
  const bytes = crypto.getRandomValues(new Uint32Array(length))
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

// There is no public sign-up: an admin creates the account here with a temporary password
// and shares it; the person changes it on their Account page.
export function UserFormModal({ onClose, onSaved }: { onClose: () => void; onSaved: (person: Profile) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('site_engineer')
  const [assignedProjectIds, setAssignedProjectIds] = useState<string[]>([])
  const [password, setPassword] = useState(generatePassword)
  const [projects, setProjects] = useState<Project[]>([])
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    fetchProjects(false).then((projectResult) => {
      if (projectResult.error) notify.error('Could not load projects for Project Manager assignment')
      setProjects(projectResult.data ?? [])
    })
  }, [])

  const errors = {
    name: touched && !name.trim() ? 'Required' : null,
    email: touched && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? 'Enter a valid email' : null,
    password: touched && password.length < MIN_PASSWORD ? `At least ${MIN_PASSWORD} characters` : null,
  }

  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(password)
      notify.success('Temporary password copied')
    } catch {
      notify.warning('Could not copy, select the password and copy it')
    }
  }

  async function submit() {
    setTouched(true)
    if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || password.length < MIN_PASSWORD) {
      focusFormField(!name.trim() ? 'u-name' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? 'u-email' : 'u-password')
      return false
    }
    if (role === 'project_manager' && assignedProjectIds.length === 0) {
      notify.warning('Assign at least one project to this Project Manager')
      return false
    }
    const projectIds = role === 'project_manager' ? assignedProjectIds : []
    const { data, error } = await createUser({
      email: email.trim().toLowerCase(),
      full_name: name.trim(),
      role,
      password,
      assigned_project_ids: projectIds,
      ...(role === 'project_manager' ? { project_ids: projectIds, has_all_projects: false } : {}),
    })
    if (error || !data) {
      notify.error(error?.code === 'conflict' ? 'Someone already uses that email' : `Could not add this person: ${error?.message ?? 'unknown error'}`)
      return false
    }
    notify.success(`${data.full_name.split(' ')[0]} can sign in now, share the temporary password`)
    onSaved(data)
    return true
  }

  const fieldClass = (error: string | null) => (error ? 'field !border-[var(--accent)]' : 'field')

  return (
    <FormModal
      title="Add a person"
      description="They sign in with this email and temporary password, and must choose their own password before using the app."
      icon={UserPlus}
      submitLabel="Create account"
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Full name" htmlFor="u-name" error={errors.name}>
        <input id="u-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Hana Bekele" autoComplete="off" className={fieldClass(errors.name)} />
      </Field>
      <Field label="Work email" htmlFor="u-email" error={errors.email}>
        <input
          id="u-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="hana@firm.com"
          autoComplete="off"
          className={fieldClass(errors.email)}
        />
      </Field>
      <Field label="Role" htmlFor="u-role">
        <CustomSelect<Role>
          id="u-role"
          value={role}
          onChange={setRole}
          options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          buttonClassName="!h-12 !rounded-2xl border-transparent"
        />
      </Field>
      <ProjectAssignmentField
        enabled={role === 'project_manager'}
        projects={projects}
        selected={assignedProjectIds}
        onChange={setAssignedProjectIds}
      />
      <Field label="Temporary password" htmlFor="u-password" error={errors.password}>
        <div className="flex gap-2">
          <input
            id="u-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            spellCheck={false}
            className={`${fieldClass(errors.password)} font-mono`}
          />
          <button
            type="button"
            onClick={() => setPassword(generatePassword())}
            aria-label="Generate a new password"
            title="Generate a new password"
            className="focus-ring flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-black/10 text-[var(--ink)] hover:bg-[var(--canvas)]"
          >
            <RefreshCw size={16} />
          </button>
          <button
            type="button"
            onClick={copyPassword}
            aria-label="Copy password"
            title="Copy password"
            className="focus-ring flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-black/10 text-[var(--ink)] hover:bg-[var(--canvas)]"
          >
            <Copy size={16} />
          </button>
        </div>
      </Field>
      <p className="rounded-2xl bg-[var(--sun-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--ink)]">
        Copy the password before you create the account and send it to them privately. It is not shown again.
      </p>
    </FormModal>
  )
}

export function ProjectAssignmentField({
  enabled,
  projects,
  selected,
  onChange,
}: {
  enabled: boolean
  projects: Project[]
  selected: string[]
  onChange: (ids: string[]) => void
}) {
  const [projectQuery, setProjectQuery] = useState('')
  const projectSearch = projectQuery.trim().toLowerCase()
  const selectedProjects = selected
    .map((id) => projects.find((p) => p.id === id))
    .filter((p): p is Project => !!p)
  const filteredProjects = projectSearch
    ? projects.filter((p) => {
        const haystack = [p.name, p.code, p.location, p.client_name].filter(Boolean).join(' ').toLowerCase()
        return haystack.includes(projectSearch)
      })
    : []

  function toggleProject(id: string) {
    onChange(selected.includes(id) ? selected.filter((p) => p !== id) : [...selected, id])
  }

  return (
    <Field
      label="Project Manager assignments"
      htmlFor="u-projects"
      hint={enabled ? undefined : 'Set the role to Project Manager above to assign review projects.'}
    >
      {!enabled ? (
        <p className="rounded-xl bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink-soft)]">
          Project assignments are only needed for Project Managers.
        </p>
      ) : projects.length === 0 ? (
        <p className="rounded-xl bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink-soft)]">No active projects available.</p>
      ) : (
        <div id="u-projects" className="space-y-2">
          {selectedProjects.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Selected projects">
              {selectedProjects.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => toggleProject(p.id)}
                    className="focus-ring inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--ink)] bg-[var(--ink)] px-3 py-1.5 text-left text-xs font-medium text-white"
                    aria-label={`Remove ${p.name}`}
                  >
                    <span className="truncate">{p.name}</span>
                    {p.code ? <span className="shrink-0 text-white/55">{p.code}</span> : null}
                    <X size={14} strokeWidth={2.5} className="shrink-0 opacity-80" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onChange(projects.map((p) => p.id))}
              disabled={selected.length === projects.length}
              className="focus-ring rounded-full border border-black/10 bg-[var(--canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-black/25 disabled:cursor-default disabled:opacity-40"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={() => onChange([])}
              disabled={selected.length === 0}
              className="focus-ring rounded-full border border-black/10 bg-[var(--canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-black/25 disabled:cursor-default disabled:opacity-40"
            >
              Clear
            </button>
            <span className="text-xs text-slate-500">
              {selected.length} of {projects.length} selected
            </span>
          </div>
          <label className="relative block">
            <span className="sr-only">Search projects</span>
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <input
              type="search"
              value={projectQuery}
              onChange={(e) => setProjectQuery(e.target.value)}
              placeholder="Search by name, code, location, or client"
              autoComplete="off"
              className="field !pl-10"
            />
          </label>
          {projectSearch.length > 0 && (
            <div className="max-h-40 space-y-2 overflow-y-auto rounded-2xl border border-black/10 bg-[var(--card)] p-2">
              {filteredProjects.map((p) => {
                const active = selected.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleProject(p.id)}
                    aria-pressed={active}
                    className={clsx(
                      'focus-ring flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-all',
                      active ? 'border-[var(--ink)] bg-[var(--ink)] text-white' : 'border-transparent hover:border-black/20 hover:bg-[var(--canvas)]',
                    )}
                  >
                    <span
                      className={clsx(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                        active ? 'bg-[var(--accent)] text-white' : 'bg-[var(--canvas)] text-[var(--ink)]',
                      )}
                    >
                      {active ? <Check size={16} strokeWidth={2.5} /> : <Building2 size={16} />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className={clsx('block truncate text-xs', active ? 'text-white/55' : 'text-slate-500')}>
                        {[p.code, p.location, p.client_name].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                )
              })}
              {filteredProjects.length === 0 && (
                <p className="px-2 py-3 text-sm text-slate-500">No projects match “{projectQuery.trim()}”.</p>
              )}
            </div>
          )}
        </div>
      )}
    </Field>
  )
}

'use client';

import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Input, Textarea } from '@/components/ui/Input';
import { MonthYearPicker } from '@/components/ui/MonthYearPicker';
import { Toast, type ToastData } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ResumePreview, DEFAULT_SECTION_ORDER } from './ResumePreview';
import { TemplateSelector } from './TemplateSelector';
import { NameTranslator } from './NameTranslator';
import { KoreanAddressFinder } from './KoreanAddressFinder';
import { printDocument, exportToWord } from '@/lib/utils';
import { saveDocument, loadDocument, NotSignedInError } from '@/lib/documents';
import { useAuth } from '@/lib/useAuth';
import { readResumePhoto, PhotoTooLargeError } from '@/lib/photo';
import { draftKey, saveDraft, loadDraft, clearDraft, draftIsNewer } from '@/lib/draft';
import { loadProfile, splitSkills, type CareerProfile } from '@/lib/profile';
import { DraftWarning } from '@/components/DraftWarning';
import { resumeProgress, type SectionId } from '@/lib/resumeProgress';
import {
  User,
  GraduationCap,
  Briefcase,
  Code2,
  Plus,
  Trash2,
  Download,
  Eye,
  EyeOff,
  Sparkles,
  X,
  Camera,
  Trophy,
  BadgeCheck,
  FolderGit2,
  Heart,
  BookOpen,
  FileType,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Save,
  Check,
  Lightbulb,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PersonalInfo, Education, WorkExperience, Skill, Award, Certificate, Project, Volunteer, Publication } from '@/types';
import { DEFAULT_LAYOUT, DEFAULT_THEME, getTheme, type LayoutId, type ThemeId } from '@/lib/templates';

const RESUME_INTRO_KEY = 'resume-intro-dismissed';

type Section = 'personal' | 'education' | 'experience' | 'skills' | 'awards' | 'certificates' | 'projects' | 'volunteer' | 'publications';

const defaultPersonal: PersonalInfo = {
  fullName: '',
  fullNameKorean: '',
  email: '',
  phone: '',
  nationality: '',
  address: '',
  dateOfBirth: '',
};

const defaultEducation: Education = {
  id: '1',
  institution: '',
  degree: '',
  field: '',
  startDate: '',
  endDate: '',
  gpa: '',
};

export function ResumeBuilder() {
  const t = useTranslations('resume');
  const tc = useTranslations('common');
  const td = useTranslations('documents');
  const [toast, setToast] = useState<ToastData | null>(null);
  const [activeSection, setActiveSection] = useState<Section>('personal');
  const [showPreview, setShowPreview] = useState(false);
  const [layoutId, setLayoutId] = useState<LayoutId>(DEFAULT_LAYOUT);
  const [themeId, setThemeId] = useState<ThemeId>(DEFAULT_THEME);
  const [showTemplateSelector, setShowTemplateSelector] = useState(false);
  const [exporting, setExporting] = useState(false);

  const photoInputRef = useRef<HTMLInputElement>(null);

  // Document section order (honored by single-column Classic templates).
  const [sectionOrder, setSectionOrder] = useState<string[]>(DEFAULT_SECTION_ORDER);
  const [showOrderPanel, setShowOrderPanel] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  function moveSection(from: number, to: number) {
    if (to < 0 || to >= sectionOrder.length) return;
    setSectionOrder((prev) => {
      const a = [...prev];
      const [m] = a.splice(from, 1);
      a.splice(to, 0, m);
      return a;
    });
  }

  const [personal, setPersonal] = useState<PersonalInfo>(defaultPersonal);
  const [education, setEducation] = useState<Education[]>([{ ...defaultEducation }]);
  const [experience, setExperience] = useState<WorkExperience[]>([]);
  // Start empty — seeding example skills made them look like real user data
  // in the live preview. The Skills section simply hides until the user adds one.
  const [skills, setSkills] = useState<Skill[]>([]);
  const [awards, setAwards] = useState<Award[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [volunteer, setVolunteer] = useState<Volunteer[]>([]);
  const [publications, setPublications] = useState<Publication[]>([]);

  // Saved-document state. documentId is kept so a second save updates the same
  // row instead of creating a duplicate.
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [draftBlocked, setDraftBlocked] = useState(false);

  // The career profile is entered once in Settings. Without this, everything in
  // it had to be typed a second time here.
  const [careerProfile, setCareerProfile] = useState<CareerProfile | null>(null);
  useEffect(() => setCareerProfile(loadProfile()), []);

  // Reopening a saved resume: /resume?doc=<id>. Waiting for the auth status
  // matters — Row Level Security returns nothing until the session is restored.
  const { user, status: authStatus } = useAuth();
  const docParam = useSearchParams().get('doc');

  // Single place that turns a stored document — from the database or from a
  // local draft — back into builder state. Every field is replaced, never
  // merged, so nothing from the previous document survives.
  const applyData = useCallback((d: Record<string, unknown>) => {
    const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
    setPersonal({ ...defaultPersonal, ...((d.personal as PersonalInfo) ?? {}) });
    setEducation(
      Array.isArray(d.education) && d.education.length > 0
        ? (d.education as Education[])
        : [{ ...defaultEducation }]
    );
    setExperience(list<WorkExperience>(d.experience));
    setSkills(list<Skill>(d.skills));
    setAwards(list<Award>(d.awards));
    setCertificates(list<Certificate>(d.certificates));
    setProjects(list<Project>(d.projects));
    setVolunteer(list<Volunteer>(d.volunteer));
    setPublications(list<Publication>(d.publications));
    setLayoutId(typeof d.layoutId === 'string' ? (d.layoutId as LayoutId) : DEFAULT_LAYOUT);
    setThemeId(typeof d.themeId === 'string' ? (d.themeId as ThemeId) : DEFAULT_THEME);
    setSectionOrder(
      Array.isArray(d.sectionOrder) ? (d.sectionOrder as string[]) : DEFAULT_SECTION_ORDER
    );
  }, []);

  // Serialized state that matches what is stored, and a one-shot flag saying
  // the next render is that stored state rather than a user edit.
  const cleanRef = useRef<string>('');
  const justSyncedRef = useRef(false);

  /** Everything worth saving, in one object. */
  const documentData = useMemo(() => ({
    personal, education, experience, skills, awards, certificates,
    projects, volunteer, publications, layoutId, themeId, sectionOrder,
  }), [personal, education, experience, skills, awards, certificates,
       projects, volunteer, publications, layoutId, themeId, sectionOrder]);

  // How complete the résumé is, and which section to point at next.
  const progress = useMemo(
    () => resumeProgress({
      personal, education, experience, skills,
      awards, certificates, projects, volunteer, publications,
    }),
    [personal, education, experience, skills, awards, certificates,
     projects, volunteer, publications]
  );

  // First-run hint. An inline card rather than a modal — it explains without
  // standing in the way, and disappears for good once dismissed.
  const [showIntro, setShowIntro] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(RESUME_INTRO_KEY) !== 'true') setShowIntro(true);
    } catch { /* storage unavailable */ }
  }, []);

  function dismissIntro() {
    setShowIntro(false);
    try { localStorage.setItem(RESUME_INTRO_KEY, 'true'); } catch { /* ignore */ }
  }

  // A brand-new document: restore whatever was being written before the page
  // was refreshed or the language was switched.
  const [draftChecked, setDraftChecked] = useState(false);
  useEffect(() => {
    if (docParam || draftChecked) return;
    setDraftChecked(true);
    const draft = loadDraft(draftKey('resume', null));
    if (draft) {
      applyData(draft.data);
      setToast({ type: 'success', message: td('draftRestored') });
    } else {
      justSyncedRef.current = true;
    }
  }, [docParam, draftChecked, applyData, td]);

  // Keep the draft current while typing. Debounced, so a photo is not
  // re-serialised on every keystroke.
  useEffect(() => {
    if (loadingDoc) return;
    const serialized = JSON.stringify(documentData);

    // Just loaded or just saved: this state matches the stored copy, so record
    // it as the clean baseline instead of writing a draft that would later look
    // like unsaved work.
    if (justSyncedRef.current) {
      justSyncedRef.current = false;
      cleanRef.current = serialized;
      clearDraft(draftKey('resume', documentId));
      return;
    }
    if (serialized === cleanRef.current) return;

    const id = setTimeout(() => {
      // A refused write is the one case worth interrupting for: the safety net
      // is off and only the person can compensate, by saving to their account.
      if (!saveDraft(draftKey('resume', documentId), documentData)) setDraftBlocked(true);
    }, 800);
    return () => clearTimeout(id);
  }, [documentData, documentId, loadingDoc]);

  useEffect(() => {
    if (authStatus === 'loading') return;
    const id = docParam;
    if (!id) return;

    if (authStatus !== 'authenticated') {
      setToast({ type: 'error', message: td('signInToOpen') });
      return;
    }

    let active = true;
    setLoadingDoc(true);
    loadDocument(id)
      .then((doc) => {
        if (!active) return;
        if (!doc || doc.kind !== 'resume') {
          setToast({ type: 'error', message: td('notFound') });
          return;
        }
        // A local draft newer than the saved copy means the user typed
        // something and never pressed Save — their work wins.
        const draft = loadDraft(draftKey('resume', doc.id));
        const useDraft = draftIsNewer(draft, doc.updated_at);
        applyData((useDraft ? draft!.data : doc.data) as Record<string, unknown>);
        justSyncedRef.current = true;
        setDocumentId(doc.id);
        setToast({
          type: 'success',
          message: useDraft ? td('draftRestored') : td('opened'),
        });
      })
      .catch((err) => {
        console.error('open resume failed:', err);
        if (active) setToast({ type: 'error', message: td('loadError') });
      })
      .finally(() => {
        if (active) setLoadingDoc(false);
      });

    return () => {
      active = false;
    };
  }, [authStatus, docParam, td, applyData]);

  async function handleSave() {
    setSaving(true);
    try {
      const saved = await saveDocument({
        id: documentId,
        kind: 'resume',
        title: personal.fullName?.trim() || td('untitled'),
        company: '',
        data: documentData,
      });
      // The account copy is now current, so the local safety net can go — and
      // the pre-save "new" draft must not reappear on the next visit.
      justSyncedRef.current = true;
      clearDraft(draftKey('resume', documentId));
      clearDraft(draftKey('resume', saved.id));
      setDocumentId(saved.id);
      setToast({ type: 'success', message: td('saved') });
    } catch (err) {
      const message = err instanceof NotSignedInError ? td('signInToSave') : td('saveError');
      if (!(err instanceof NotSignedInError)) console.error('save resume failed:', err);
      setToast({ type: 'error', message });
    } finally {
      setSaving(false);
    }
  }

  const sections = [
    { id: 'personal' as Section, icon: <User className="w-4 h-4" />, label: t('sections.personal') },
    { id: 'education' as Section, icon: <GraduationCap className="w-4 h-4" />, label: t('sections.education') },
    { id: 'experience' as Section, icon: <Briefcase className="w-4 h-4" />, label: t('sections.experience') },
    { id: 'skills' as Section, icon: <Code2 className="w-4 h-4" />, label: t('sections.skills') },
    { id: 'awards' as Section, icon: <Trophy className="w-4 h-4" />, label: t('sections.awards') },
    { id: 'certificates' as Section, icon: <BadgeCheck className="w-4 h-4" />, label: t('sections.certificates') },
    { id: 'projects' as Section, icon: <FolderGit2 className="w-4 h-4" />, label: t('sections.projects') },
    { id: 'volunteer' as Section, icon: <Heart className="w-4 h-4" />, label: t('sections.volunteer') },
    { id: 'publications' as Section, icon: <BookOpen className="w-4 h-4" />, label: t('sections.publications') },
  ];

  function addEducation() {
    setEducation([...education, { ...defaultEducation, id: Date.now().toString() }]);
  }

  function removeEducation(id: string) {
    setEducation(education.filter((e) => e.id !== id));
  }

  function addExperience() {
    setExperience([...experience, {
      id: Date.now().toString(),
      company: '',
      position: '',
      startDate: '',
      endDate: '',
      current: false,
      description: '',
      achievements: [],
    }]);
  }

  function removeExperience(id: string) {
    setExperience(experience.filter((e) => e.id !== id));
  }

  function addSkill() {
    setSkills([...skills, {
      id: Date.now().toString(),
      name: '',
      level: 'intermediate',
      category: 'General',
    }]);
  }

  function removeSkill(id: string) {
    setSkills(skills.filter((s) => s.id !== id));
  }

  function addAward() {
    setAwards([...awards, { id: Date.now().toString(), title: '', organization: '', date: '', type: 'award' }]);
  }
  function removeAward(id: string) { setAwards(awards.filter((a) => a.id !== id)); }

  function addCertificate() {
    setCertificates([...certificates, { id: Date.now().toString(), name: '', issuer: '', date: '' }]);
  }
  function removeCertificate(id: string) { setCertificates(certificates.filter((c) => c.id !== id)); }

  function addProject() {
    setProjects([...projects, { id: Date.now().toString(), title: '', role: '', startDate: '', endDate: '', current: false, description: '' }]);
  }
  function removeProject(id: string) { setProjects(projects.filter((p) => p.id !== id)); }

  function addVolunteer() {
    setVolunteer([...volunteer, { id: Date.now().toString(), organization: '', role: '', startDate: '', endDate: '', current: false, description: '' }]);
  }
  function removeVolunteer(id: string) { setVolunteer(volunteer.filter((v) => v.id !== id)); }

  function addPublication() {
    setPublications([...publications, { id: Date.now().toString(), title: '', type: 'journal', publisher: '', date: '' }]);
  }
  function removePublication(id: string) { setPublications(publications.filter((p) => p.id !== id)); }

  // What the account and the career profile could still contribute. Only empty
  // fields count, so the buttons disappear once there is nothing left to add
  // and never offer to overwrite something already typed.
  const profileSkillNames = useMemo(
    () => splitSkills(careerProfile?.skills ?? ''),
    [careerProfile]
  );
  const canFillPersonal =
    (!personal.fullName.trim() && Boolean(user?.name)) ||
    (!personal.email.trim() && Boolean(user?.email));
  const canFillSkills = skills.length === 0 && profileSkillNames.length > 0;

  function fillPersonalFromProfile() {
    const next = { ...personal };
    if (!next.fullName.trim() && user?.name) next.fullName = user.name;
    if (!next.email.trim() && user?.email) next.email = user.email;
    setPersonal(next);
    setToast({ type: 'success', message: t('builder.filledFields') });
  }

  function fillSkillsFromProfile() {
    setSkills(
      profileSkillNames.map((name) => ({
        id: crypto.randomUUID(),
        name,
        // The profile is one free-text box, so it says nothing about level.
        // Everything lands on the middle rung for the person to adjust; the
        // alternative is claiming a proficiency they never stated.
        level: 'intermediate' as const,
        category: '',
      }))
    );
    setToast({ type: 'success', message: t('builder.filledSkills') });
  }

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const photo = await readResumePhoto(file);
      setPersonal((prev) => ({ ...prev, photo }));
    } catch (err) {
      if (err instanceof PhotoTooLargeError) {
        setToast({ type: 'error', message: t('personal.photoTooLarge') });
      } else {
        console.error('photo upload failed:', err);
        setToast({ type: 'error', message: tc('toast.pdfError') });
      }
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      if (!showPreview) setShowPreview(true);
      // Give the preview a moment to mount if it was just shown.
      await new Promise((r) => setTimeout(r, 100));
      // Text-based export: keeps the text selectable and ATS-readable.
      printDocument('resume-preview', `resume-${personal.fullName || 'koreer'}`);
      setToast({ type: 'success', message: tc('toast.printHint') });
    } catch (err) {
      console.error('PDF export failed:', err);
      setToast({ type: 'error', message: tc('toast.pdfError') });
    } finally {
      setExporting(false);
    }
  }

  function handleExportWord() {
    try {
      if (!showPreview) setShowPreview(true);
      exportToWord('resume-preview', `resume-${personal.fullName || 'koreer'}`);
      setToast({ type: 'success', message: tc('toast.wordReady') });
    } catch (err) {
      console.error('Word export failed:', err);
      setToast({ type: 'error', message: tc('toast.wordError') });
    }
  }

  return (
    <div className="flex flex-col lg:flex-row gap-6">
      {/* Left: Editor */}
      <div className="w-full lg:w-[480px] flex-shrink-0 space-y-4">
        {/* First-run hint. Inline and dismissible; a modal here would block the
            very form it is describing. */}
        {showIntro && (
          <div className="relative rounded-2xl border border-indigo-100 dark:border-indigo-500/20 bg-indigo-50/60 dark:bg-indigo-500/5 p-4 pr-10">
            <button
              type="button"
              onClick={dismissIntro}
              aria-label={t('builder.introGotIt')}
              className="absolute top-3 right-3 p-1 rounded-lg text-indigo-400 hover:text-indigo-600 hover:bg-indigo-100 dark:hover:bg-indigo-500/10 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <p className="flex items-center gap-2 text-sm font-semibold text-indigo-700 dark:text-indigo-300 mb-2">
              <Lightbulb className="w-4 h-4" />
              {t('builder.introTitle')}
            </p>
            <ol className="space-y-1 text-xs text-indigo-900/80 dark:text-indigo-200/80 leading-relaxed">
              <li>1. {t('builder.introStep1')}</li>
              <li>2. {t('builder.introStep2')}</li>
              <li>3. {t('builder.introStep3')}</li>
            </ol>
          </div>
        )}

        {draftBlocked && <DraftWarning />}

        {/* Progress. Nothing told the user how far along they were, or what was
            still missing — the commonest question in a form this long. */}
        <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4">
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {progress.percent === 100
                ? t('builder.progressDone')
                : t('builder.progressTitle', { percent: progress.percent })}
            </p>
            <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
              {progress.percent}%
            </span>
          </div>

          <div
            className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden"
            role="progressbar"
            aria-valuenow={progress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-500"
              style={{ width: `${progress.percent}%` }}
            />
          </div>

          {progress.nextSection && (
            <button
              type="button"
              onClick={() => setActiveSection(progress.nextSection as Section)}
              className="mt-2.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              {t('builder.nextStep', { section: t(`sections.${progress.nextSection}`) })}
            </button>
          )}
        </div>

        {/* Editing an existing saved document — makes it obvious that Save
            updates this copy instead of creating another one. */}
        {documentId && (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-100 dark:border-indigo-500/20">
            <Save className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
            <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
              {td('editing')}
            </span>
          </div>
        )}
        {/* Template & Actions bar */}
        <div className="flex flex-wrap items-center gap-3 p-4 bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800">
          <button
            onClick={() => setShowTemplateSelector(true)}
            className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 transition-all text-sm text-gray-700 dark:text-gray-300"
          >
            <span className="text-xs text-gray-400 dark:text-gray-500">{t('builder.template')}:</span>
            <Badge variant="purple" size="sm">{t(`templates.layout.${layoutId}.name`)}</Badge>
            <span
              className="w-3.5 h-3.5 rounded-full ring-1 ring-black/10 flex-shrink-0"
              style={{ background: getTheme(themeId).gradient }}
              aria-hidden="true"
            />
            <span className="text-xs text-gray-400 dark:text-gray-500">{t(`templates.color.${themeId}`)}</span>
          </button>
          <Button
            variant="secondary"
            size="sm"
            icon={showPreview ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            onClick={() => setShowPreview(!showPreview)}
            className="lg:hidden"
          >
            {showPreview ? t('builder.hide') : t('builder.preview')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<Save className="w-4 h-4" />}
            loading={saving || loadingDoc}
            onClick={handleSave}
          >
            {td('save')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<FileType className="w-4 h-4" />}
            onClick={handleExportWord}
          >
            Word
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={<Download className="w-4 h-4" />}
            loading={exporting}
            onClick={handleExport}
          >
            PDF
          </Button>
        </div>

        {/* Section order (drag or use arrows) */}
        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowOrderPanel((v) => !v)}
            className="w-full flex items-center justify-between p-3.5 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
          >
            <span className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
              <GripVertical className="w-4 h-4 text-gray-400" />
              {t('sectionOrder.title')}
            </span>
            {showOrderPanel ? <ArrowUp className="w-4 h-4 text-gray-400" /> : <ArrowDown className="w-4 h-4 text-gray-400" />}
          </button>
          {showOrderPanel && (
            <div className="px-3 pb-3 space-y-1.5 animate-slide-down">
              <p className="text-xs text-gray-400 dark:text-gray-500 px-1 pb-1">{t('sectionOrder.note')}</p>
              {sectionOrder.map((id, i) => (
                <div
                  key={id}
                  draggable
                  onDragStart={() => setDragIndex(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => { if (dragIndex !== null) moveSection(dragIndex, i); setDragIndex(null); }}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 cursor-grab active:cursor-grabbing"
                >
                  <GripVertical className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  <span className="flex-1 text-sm text-gray-700 dark:text-gray-300 truncate">{t(`sections.${id}`)}</span>
                  <button type="button" onClick={() => moveSection(i, i - 1)} disabled={i === 0} className="p-1 rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-30 disabled:cursor-not-allowed" title={t('sectionOrder.moveUp')}>
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => moveSection(i, i + 1)} disabled={i === sectionOrder.length - 1} className="p-1 rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-30 disabled:cursor-not-allowed" title={t('sectionOrder.moveDown')}>
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sections. A wrapping grid rather than a horizontal scroller: every
            section is visible at once, and each one shows whether it holds
            anything, so nothing is silently forgotten. */}
        <div className="grid grid-cols-3 gap-1.5 p-1.5 bg-gray-100 dark:bg-gray-800/50 rounded-2xl">
          {sections.map((section) => {
            const count = progress.counts[section.id as SectionId] ?? 0;
            const isActive = activeSection === section.id;
            return (
              <button
                key={section.id}
                onClick={() => setActiveSection(section.id)}
                title={section.label}
                aria-current={isActive ? 'true' : undefined}
                className={cn(
                  'relative flex flex-col items-center gap-1 py-2.5 px-2 rounded-xl text-xs font-medium transition-all duration-150',
                  isActive
                    ? 'bg-white dark:bg-gray-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : count > 0
                      ? 'text-gray-700 dark:text-gray-300 hover:bg-white/60 dark:hover:bg-gray-900/40'
                      : 'text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-400'
                )}
              >
                {section.icon}
                <span className="text-[10px] leading-tight text-center line-clamp-2">
                  {section.label}
                </span>

                {count > 0 && (
                  <span
                    className="absolute top-1 right-1 min-w-[14px] h-[14px] px-1 rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center"
                    aria-hidden="true"
                  >
                    {section.id === 'personal' ? <Check className="w-2.5 h-2.5" /> : count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Section content */}
        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">

          {/* Personal Info */}
          {activeSection === 'personal' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex items-center justify-between mb-2">
                <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                  <User className="w-4 h-4 text-indigo-500" />
                  {t('sections.personal')}
                </h2>
                {canFillPersonal && (
                  <button
                    type="button"
                    onClick={fillPersonalFromProfile}
                    className="text-xs text-indigo-600 dark:text-indigo-400 flex items-center gap-1 hover:underline"
                  >
                    <Sparkles className="w-3 h-3" />
                    {t('builder.fillFromProfile')}
                  </button>
                )}
              </div>

              {/* Photo upload area */}
              <div className="relative">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handlePhotoChange}
                />
                {personal.photo ? (
                  <div className="flex items-center gap-4 p-3 border border-gray-200 dark:border-gray-700 rounded-xl">
                    <img
                      src={personal.photo}
                      alt={t('personal.photo')}
                      className="w-16 h-16 rounded-full object-cover flex-shrink-0 border-2 border-indigo-200 dark:border-indigo-700"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('personal.photoUploaded')}</p>
                      <button
                        onClick={() => photoInputRef.current?.click()}
                        className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline mt-0.5 flex items-center gap-1"
                      >
                        <Camera className="w-3 h-3" />
                        {t('personal.changePhoto')}
                      </button>
                    </div>
                    <button
                      onClick={() => setPersonal((prev) => ({ ...prev, photo: undefined }))}
                      className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors flex-shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="w-full border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-4 text-center hover:border-indigo-300 dark:hover:border-indigo-600 transition-colors cursor-pointer"
                  >
                    <div className="w-16 h-16 rounded-full bg-gray-100 dark:bg-gray-800 mx-auto mb-2 flex items-center justify-center">
                      <User className="w-8 h-8 text-gray-400" />
                    </div>
                    <p className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('personal.uploadPhoto')}</p>
                    <p className="text-xs text-gray-400 mt-1">{t('builder.photoHint')}</p>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label={t('personal.fullName')}
                  placeholder="Abdushukur Yusupov"
                  value={personal.fullName}
                  onChange={(e) => setPersonal({ ...personal, fullName: e.target.value })}
                />
                <Input
                  label={t('personal.fullNameKorean')}
                  placeholder="아브두슈쿠르"
                  value={personal.fullNameKorean || ''}
                  onChange={(e) => setPersonal({ ...personal, fullNameKorean: e.target.value })}
                />
              </div>

              {/* Name translator */}
              <div className="-mt-1">
                <NameTranslator
                  label={t('personal.translateName')}
                  fullName={personal.fullName}
                  koreanName={personal.fullNameKorean || ''}
                  onApplyFullName={(v) => setPersonal((p) => ({ ...p, fullName: v }))}
                  onApplyKorean={(v) => setPersonal((p) => ({ ...p, fullNameKorean: v }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label={t('personal.email')}
                  type="email"
                  placeholder="you@example.com"
                  value={personal.email}
                  onChange={(e) => setPersonal({ ...personal, email: e.target.value })}
                />
                <Input
                  label={t('personal.phone')}
                  placeholder="010-1234-5678"
                  value={personal.phone}
                  onChange={(e) => setPersonal({ ...personal, phone: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label={t('personal.dateOfBirth')}
                  type="date"
                  min="1950-01-01"
                  max="2012-12-31"
                  value={personal.dateOfBirth || ''}
                  onChange={(e) => setPersonal({ ...personal, dateOfBirth: e.target.value })}
                />
                <Input
                  label={t('personal.nationality')}
                  placeholder="우즈베키스탄"
                  value={personal.nationality}
                  onChange={(e) => setPersonal({ ...personal, nationality: e.target.value })}
                />
              </div>
              {/* Typing and looking up, side by side. Someone already in Korea
                  cannot spell their own address; someone applying from abroad
                  has no Korean address to look up. Neither path may be the
                  only one. */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="personal-address"
                    className="block text-sm font-medium text-gray-700 dark:text-gray-300"
                  >
                    {t('personal.address')}
                  </label>
                  <KoreanAddressFinder
                    onSelect={(address) => setPersonal((prev) => ({ ...prev, address }))}
                  />
                </div>
                <Input
                  id="personal-address"
                  placeholder="서울특별시 성동구"
                  value={personal.address || ''}
                  onChange={(e) => setPersonal({ ...personal, address: e.target.value })}
                />
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                  {t('personal.addressManualHint')}
                </p>
              </div>
            </div>
          )}

          {/* Education */}
          {activeSection === 'education' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex items-center justify-between mb-2">
                <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                  <GraduationCap className="w-4 h-4 text-indigo-500" />
                  {t('sections.education')}
                </h2>
              </div>
              {education.map((edu, i) => (
                <div key={edu.id} className="p-4 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">#{i + 1}</span>
                    {education.length > 1 && (
                      <button
                        onClick={() => removeEducation(edu.id)}
                      aria-label={tc('removeItem', { item: edu.institution.trim() || t('sections.education') })}
                        className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <Input
                    label={t('education.institution')}
                    placeholder="한양대학교"
                    value={edu.institution}
                    onChange={(e) => {
                      const updated = [...education];
                      updated[i].institution = e.target.value;
                      setEducation(updated);
                    }}
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      label={t('education.degree')}
                      placeholder="학사"
                      value={edu.degree}
                      onChange={(e) => {
                        const updated = [...education];
                        updated[i].degree = e.target.value;
                        setEducation(updated);
                      }}
                    />
                    <Input
                      label={t('education.field')}
                      placeholder="컴퓨터공학"
                      value={edu.field}
                      onChange={(e) => {
                        const updated = [...education];
                        updated[i].field = e.target.value;
                        setEducation(updated);
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <MonthYearPicker
                      label={t('education.startDate')}
                      value={edu.startDate}
                      onChange={(v) => {
                        const updated = [...education];
                        updated[i].startDate = v;
                        setEducation(updated);
                      }}
                    />
                    <MonthYearPicker
                      label={t('education.endDate')}
                      value={edu.endDate}
                      onChange={(v) => {
                        const updated = [...education];
                        updated[i].endDate = v;
                        setEducation(updated);
                      }}
                    />
                  </div>
                  <Input
                    label={t('education.gpa')}
                    placeholder="4.2 / 4.5"
                    value={edu.gpa || ''}
                    onChange={(e) => {
                      const updated = [...education];
                      updated[i].gpa = e.target.value;
                      setEducation(updated);
                    }}
                  />
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={addEducation}
                className="w-full"
              >
                {t('education.add')}
              </Button>
            </div>
          )}

          {/* Experience */}
          {activeSection === 'experience' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex items-center justify-between mb-2">
                <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-indigo-500" />
                  {t('sections.experience')}
                </h2>
              </div>
              {experience.length === 0 && (
                <div className="text-center py-8 text-gray-400 dark:text-gray-500">
                  <Briefcase className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">No experience added yet</p>
                </div>
              )}
              {experience.map((exp, i) => (
                <div key={exp.id} className="p-4 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">#{i + 1}</span>
                    <button
                      onClick={() => removeExperience(exp.id)}
                      aria-label={tc('removeItem', { item: exp.company.trim() || t('sections.experience') })}
                      className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      label={t('experience.company')}
                      placeholder="삼성전자"
                      value={exp.company}
                      onChange={(e) => {
                        const updated = [...experience];
                        updated[i].company = e.target.value;
                        setExperience(updated);
                      }}
                    />
                    <Input
                      label={t('experience.position')}
                      placeholder="소프트웨어 엔지니어"
                      value={exp.position}
                      onChange={(e) => {
                        const updated = [...experience];
                        updated[i].position = e.target.value;
                        setExperience(updated);
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <MonthYearPicker
                      label={t('experience.startDate')}
                      value={exp.startDate}
                      onChange={(v) => {
                        const updated = [...experience];
                        updated[i].startDate = v;
                        setExperience(updated);
                      }}
                    />
                    <MonthYearPicker
                      label={exp.current ? '' : t('experience.endDate')}
                      value={exp.endDate}
                      disabled={exp.current}
                      onChange={(v) => {
                        const updated = [...experience];
                        updated[i].endDate = v;
                        setExperience(updated);
                      }}
                    />
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exp.current}
                      onChange={(e) => {
                        const updated = [...experience];
                        updated[i].current = e.target.checked;
                        setExperience(updated);
                      }}
                      className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">{t('experience.current')}</span>
                  </label>
                  <Textarea
                    label={t('experience.description')}
                    placeholder="담당 업무와 성과를 구체적으로 작성하세요"
                    value={exp.description}
                    rows={3}
                    onChange={(e) => {
                      const updated = [...experience];
                      updated[i].description = e.target.value;
                      setExperience(updated);
                    }}
                  />
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={addExperience}
                className="w-full"
              >
                {t('experience.add')}
              </Button>
            </div>
          )}

          {/* Skills */}
          {activeSection === 'skills' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex items-center justify-between mb-2">
                <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-indigo-500" />
                  {t('sections.skills')}
                </h2>
                {canFillSkills && (
                  <button
                    type="button"
                    onClick={fillSkillsFromProfile}
                    className="text-xs text-indigo-600 dark:text-indigo-400 flex items-center gap-1 hover:underline"
                  >
                    <Sparkles className="w-3 h-3" />
                    {t('builder.fillFromProfile')}
                  </button>
                )}
              </div>
              <div className="space-y-3">
                {skills.map((skill, i) => (
                  <div key={skill.id} className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800">
                    <div className="flex-1 min-w-0 grid grid-cols-2 gap-2">
                      <input
                        className="text-sm bg-transparent border-none outline-none text-gray-900 dark:text-white placeholder:text-gray-400 font-medium"
                        placeholder={t('skills.name')}
                        value={skill.name}
                        onChange={(e) => {
                          const updated = [...skills];
                          updated[i].name = e.target.value;
                          setSkills(updated);
                        }}
                      />
                      <select
                        className="text-xs bg-transparent border-none outline-none text-gray-500 dark:text-gray-400"
                        value={skill.level}
                        onChange={(e) => {
                          const updated = [...skills];
                          updated[i].level = e.target.value as Skill['level'];
                          setSkills(updated);
                        }}
                      >
                        <option value="beginner">{t('skills.beginner')}</option>
                        <option value="intermediate">{t('skills.intermediate')}</option>
                        <option value="advanced">{t('skills.advanced')}</option>
                        <option value="expert">{t('skills.expert')}</option>
                      </select>
                    </div>
                    <div className={cn(
                      'w-2 h-2 rounded-full flex-shrink-0',
                      skill.level === 'beginner' && 'bg-gray-300',
                      skill.level === 'intermediate' && 'bg-yellow-400',
                      skill.level === 'advanced' && 'bg-blue-500',
                      skill.level === 'expert' && 'bg-green-500',
                    )} />
                    <button
                      onClick={() => removeSkill(skill.id)}
                      aria-label={tc('removeItem', { item: skill.name.trim() || t('sections.skills') })}
                      className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors flex-shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <Button
                variant="outline"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={addSkill}
                className="w-full"
              >
                {t('skills.add')}
              </Button>
            </div>
          )}
          {/* Awards & Scholarships */}
          {activeSection === 'awards' && (
            <div className="space-y-4 animate-fade-in">
              <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2 mb-2">
                <Trophy className="w-4 h-4 text-indigo-500" />
                {t('sections.awards')}
              </h2>
              {awards.length === 0 && (
                <div className="text-center py-8 text-gray-400 dark:text-gray-500">
                  <Trophy className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">수상 / 장학금 없음</p>
                </div>
              )}
              {awards.map((award, i) => (
                <div key={award.id} className="p-4 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">#{i + 1}</span>
                    <button onClick={() => removeAward(award.id)}
                      aria-label={tc('removeItem', { item: t('sections.awards') })} className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <Input label={t('awards.title')} placeholder="국가장학금 1유형" value={award.title}
                    onChange={(e) => { const u = [...awards]; u[i].title = e.target.value; setAwards(u); }} />
                  <div className="grid grid-cols-2 gap-3">
                    <Input label={t('awards.organization')} placeholder="한국장학재단" value={award.organization}
                      onChange={(e) => { const u = [...awards]; u[i].organization = e.target.value; setAwards(u); }} />
                    <MonthYearPicker label={t('awards.date')} value={award.date}
                      onChange={(v) => { const u = [...awards]; u[i].date = v; setAwards(u); }} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{t('awards.type')}</label>
                    <select value={award.type}
                      onChange={(e) => { const u = [...awards]; u[i].type = e.target.value as Award['type']; setAwards(u); }}
                      className="w-full text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500">
                      <option value="award">{t('awards.typeAward')}</option>
                      <option value="scholarship">{t('awards.typeScholarship')}</option>
                      <option value="honor">{t('awards.typeHonor')}</option>
                    </select>
                  </div>
                  <Input label={t('awards.description')} placeholder="수상 내용 및 의미" value={award.description || ''}
                    onChange={(e) => { const u = [...awards]; u[i].description = e.target.value; setAwards(u); }} />
                </div>
              ))}
              <Button variant="outline" size="sm" icon={<Plus className="w-4 h-4" />} onClick={addAward} className="w-full">
                {t('awards.add')}
              </Button>
            </div>
          )}

          {/* Certificates */}
          {activeSection === 'certificates' && (
            <div className="space-y-4 animate-fade-in">
              <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2 mb-2">
                <BadgeCheck className="w-4 h-4 text-indigo-500" />
                {t('sections.certificates')}
              </h2>
              {certificates.length === 0 && (
                <div className="text-center py-8 text-gray-400 dark:text-gray-500">
                  <BadgeCheck className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">자격증 없음</p>
                </div>
              )}
              {certificates.map((cert, i) => (
                <div key={cert.id} className="p-4 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">#{i + 1}</span>
                    <button onClick={() => removeCertificate(cert.id)}
                      aria-label={tc('removeItem', { item: t('sections.certificates') })} className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <Input label={t('certificates.name')} placeholder="TOPIK II (한국어능력시험)" value={cert.name}
                    onChange={(e) => { const u = [...certificates]; u[i].name = e.target.value; setCertificates(u); }} />
                  <div className="grid grid-cols-2 gap-3">
                    <Input label={t('certificates.issuer')} placeholder="국립국제교육원" value={cert.issuer}
                      onChange={(e) => { const u = [...certificates]; u[i].issuer = e.target.value; setCertificates(u); }} />
                    <MonthYearPicker label={t('certificates.date')} value={cert.date}
                      onChange={(v) => { const u = [...certificates]; u[i].date = v; setCertificates(u); }} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Input label={t('certificates.score')} placeholder="6급 / 560점" value={cert.score || ''}
                      onChange={(e) => { const u = [...certificates]; u[i].score = e.target.value; setCertificates(u); }} />
                    <Input label={t('certificates.credentialId')} placeholder="2024-TOPIK-12345" value={cert.credentialId || ''}
                      onChange={(e) => { const u = [...certificates]; u[i].credentialId = e.target.value; setCertificates(u); }} />
                  </div>
                </div>
              ))}
              <Button variant="outline" size="sm" icon={<Plus className="w-4 h-4" />} onClick={addCertificate} className="w-full">
                {t('certificates.add')}
              </Button>
            </div>
          )}

          {/* Projects */}
          {activeSection === 'projects' && (
            <div className="space-y-4 animate-fade-in">
              <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2 mb-2">
                <FolderGit2 className="w-4 h-4 text-indigo-500" />
                {t('sections.projects')}
              </h2>
              {projects.length === 0 && (
                <div className="text-center py-8 text-gray-400 dark:text-gray-500">
                  <FolderGit2 className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">프로젝트 없음</p>
                </div>
              )}
              {projects.map((proj, i) => (
                <div key={proj.id} className="p-4 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">#{i + 1}</span>
                    <button onClick={() => removeProject(proj.id)}
                      aria-label={tc('removeItem', { item: t('sections.projects') })} className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Input label={t('projects.title')} placeholder="AI 이력서 생성기" value={proj.title}
                      onChange={(e) => { const u = [...projects]; u[i].title = e.target.value; setProjects(u); }} />
                    <Input label={t('projects.role')} placeholder="팀장 / 백엔드 개발자" value={proj.role}
                      onChange={(e) => { const u = [...projects]; u[i].role = e.target.value; setProjects(u); }} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <MonthYearPicker label={t('projects.startDate')} value={proj.startDate}
                      onChange={(v) => { const u = [...projects]; u[i].startDate = v; setProjects(u); }} />
                    <MonthYearPicker label={proj.current ? '' : t('projects.endDate')} value={proj.endDate} disabled={proj.current}
                      onChange={(v) => { const u = [...projects]; u[i].endDate = v; setProjects(u); }} />
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={proj.current}
                      onChange={(e) => { const u = [...projects]; u[i].current = e.target.checked; setProjects(u); }}
                      className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500" />
                    <span className="text-sm text-gray-700 dark:text-gray-300">{t('projects.current')}</span>
                  </label>
                  <Input label={t('projects.technologies')} placeholder="React, Next.js, Python, PostgreSQL" value={proj.technologies || ''}
                    onChange={(e) => { const u = [...projects]; u[i].technologies = e.target.value; setProjects(u); }} />
                  <Textarea label={t('projects.description')} placeholder="프로젝트 목적, 역할, 성과를 설명하세요" value={proj.description} rows={3}
                    onChange={(e) => { const u = [...projects]; u[i].description = e.target.value; setProjects(u); }} />
                  <Input label={t('projects.url')} placeholder="https://github.com/..." value={proj.url || ''}
                    onChange={(e) => { const u = [...projects]; u[i].url = e.target.value; setProjects(u); }} />
                </div>
              ))}
              <Button variant="outline" size="sm" icon={<Plus className="w-4 h-4" />} onClick={addProject} className="w-full">
                {t('projects.add')}
              </Button>
            </div>
          )}

          {/* Volunteer */}
          {activeSection === 'volunteer' && (
            <div className="space-y-4 animate-fade-in">
              <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2 mb-2">
                <Heart className="w-4 h-4 text-indigo-500" />
                {t('sections.volunteer')}
              </h2>
              {volunteer.length === 0 && (
                <div className="text-center py-8 text-gray-400 dark:text-gray-500">
                  <Heart className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">봉사활동 없음</p>
                </div>
              )}
              {volunteer.map((vol, i) => (
                <div key={vol.id} className="p-4 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">#{i + 1}</span>
                    <button onClick={() => removeVolunteer(vol.id)}
                      aria-label={tc('removeItem', { item: t('sections.volunteer') })} className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Input label={t('volunteer.organization')} placeholder="대한적십자사" value={vol.organization}
                      onChange={(e) => { const u = [...volunteer]; u[i].organization = e.target.value; setVolunteer(u); }} />
                    <Input label={t('volunteer.role')} placeholder="의료 통역 봉사" value={vol.role}
                      onChange={(e) => { const u = [...volunteer]; u[i].role = e.target.value; setVolunteer(u); }} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <MonthYearPicker label={t('volunteer.startDate')} value={vol.startDate}
                      onChange={(v) => { const u = [...volunteer]; u[i].startDate = v; setVolunteer(u); }} />
                    <MonthYearPicker label={vol.current ? '' : t('volunteer.endDate')} value={vol.endDate} disabled={vol.current}
                      onChange={(v) => { const u = [...volunteer]; u[i].endDate = v; setVolunteer(u); }} />
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={vol.current}
                      onChange={(e) => { const u = [...volunteer]; u[i].current = e.target.checked; setVolunteer(u); }}
                      className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500" />
                    <span className="text-sm text-gray-700 dark:text-gray-300">{t('volunteer.current')}</span>
                  </label>
                  <Textarea label={t('volunteer.description')} placeholder="활동 내용 및 역할" value={vol.description} rows={2}
                    onChange={(e) => { const u = [...volunteer]; u[i].description = e.target.value; setVolunteer(u); }} />
                </div>
              ))}
              <Button variant="outline" size="sm" icon={<Plus className="w-4 h-4" />} onClick={addVolunteer} className="w-full">
                {t('volunteer.add')}
              </Button>
            </div>
          )}

          {/* Publications */}
          {activeSection === 'publications' && (
            <div className="space-y-4 animate-fade-in">
              <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2 mb-2">
                <BookOpen className="w-4 h-4 text-indigo-500" />
                {t('sections.publications')}
              </h2>
              {publications.length === 0 && (
                <div className="text-center py-8 text-gray-400 dark:text-gray-500">
                  <BookOpen className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">논문 없음</p>
                </div>
              )}
              {publications.map((pub, i) => (
                <div key={pub.id} className="p-4 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">#{i + 1}</span>
                    <button onClick={() => removePublication(pub.id)}
                      aria-label={tc('removeItem', { item: t('sections.publications') })} className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{t('publications.type')}</label>
                    <select value={pub.type}
                      onChange={(e) => { const u = [...publications]; u[i].type = e.target.value as Publication['type']; setPublications(u); }}
                      className="w-full text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500">
                      <option value="thesis">{t('publications.typeThesis')}</option>
                      <option value="journal">{t('publications.typeJournal')}</option>
                      <option value="proceedings">{t('publications.typeProceedings')}</option>
                    </select>
                  </div>
                  <Textarea label={t('publications.title')} placeholder="논문 제목을 입력하세요" value={pub.title} rows={2}
                    onChange={(e) => { const u = [...publications]; u[i].title = e.target.value; setPublications(u); }} />
                  <div className="grid grid-cols-2 gap-3">
                    <Input label={t('publications.publisher')} placeholder="한국정보과학회" value={pub.publisher}
                      onChange={(e) => { const u = [...publications]; u[i].publisher = e.target.value; setPublications(u); }} />
                    <MonthYearPicker label={t('publications.date')} value={pub.date}
                      onChange={(v) => { const u = [...publications]; u[i].date = v; setPublications(u); }} />
                  </div>
                  <Input label={t('publications.authors')} placeholder="홍길동, 김철수, ..." value={pub.authors || ''}
                    onChange={(e) => { const u = [...publications]; u[i].authors = e.target.value; setPublications(u); }} />
                  <Input label={t('publications.doi')} placeholder="https://doi.org/..." value={pub.doi || ''}
                    onChange={(e) => { const u = [...publications]; u[i].doi = e.target.value; setPublications(u); }} />
                  <Textarea label={t('publications.description')} placeholder="초록 또는 요약" value={pub.description || ''} rows={2}
                    onChange={(e) => { const u = [...publications]; u[i].description = e.target.value; setPublications(u); }} />
                </div>
              ))}
              <Button variant="outline" size="sm" icon={<Plus className="w-4 h-4" />} onClick={addPublication} className="w-full">
                {t('publications.add')}
              </Button>
            </div>
          )}

        </div>
      </div>

      {/* Right: Preview */}
      <div className={cn(
        'flex-1 min-w-0',
        showPreview ? 'block' : 'hidden lg:block'
      )}>
        <div className="sticky top-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('builder.livePreview')}</h3>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                icon={<FileType className="w-4 h-4" />}
                onClick={handleExportWord}
              >
                Word
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={<Download className="w-4 h-4" />}
                loading={exporting}
                onClick={handleExport}
              >
                PDF
              </Button>
            </div>
          </div>
          <div className="bg-white rounded-2xl shadow-xl overflow-auto max-h-[calc(100vh-12rem)] border border-gray-200">
            <ResumePreview
              personal={personal}
              education={education}
              experience={experience}
              skills={skills}
              awards={awards}
              certificates={certificates}
              projects={projects}
              volunteer={volunteer}
              publications={publications}
              layoutId={layoutId}
              themeId={themeId}
              sectionOrder={sectionOrder}
            />
          </div>
        </div>
      </div>

      {/* Template Selector Modal */}
      {showTemplateSelector && (
        <TemplateSelector
          layoutId={layoutId}
          themeId={themeId}
          onLayout={setLayoutId}
          onTheme={setThemeId}
          onClose={() => setShowTemplateSelector(false)}
        />
      )}

      <Toast toast={toast} onClose={() => setToast(null)} closeLabel={tc('close')} />
    </div>
  );
}

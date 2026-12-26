'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef } from 'react';
import type { LayoutId, ThemeId } from '@/lib/templates';

// Browser only: the Korean form prints today's date, which a page built last
// week would get wrong. It also keeps the templates out of the first download.
const ResumePreview = dynamic(
  () => import('@/components/resume/ResumePreview').then((m) => m.ResumePreview),
  { ssr: false }
);

// An invented applicant. Korean in every locale, because the document is.
const sample = {
  personal: {
    fullName: 'Aziz Karimov', fullNameKorean: '아지즈 카리모프', email: 'aziz@example.com',
    phone: '010-0000-0000', address: '서울특별시 성동구', dateOfBirth: '2002-04-17', nationality: '우즈베키스탄',
  },
  education: [
    { id: 'e1', institution: '한국대학교', degree: '학사', field: '경영학과', startDate: '2021-03', endDate: '2025-02', gpa: '3.8 / 4.5' },
  ],
  experience: [
    { id: 'x1', company: '카페 온도', position: '매장 스태프', startDate: '2023-07', endDate: '2024-12', current: false, description: '주말 하루 평균 120명 고객 응대', achievements: [] },
    { id: 'x2', company: '국제교류처', position: '통역 봉사', startDate: '2022-09', endDate: '2023-06', current: false, description: '신입 유학생 오리엔테이션 통역', achievements: [] },
  ],
  skills: [
    { id: 's1', name: 'Excel', level: 'advanced' as const, category: '사무' },
    { id: 's2', name: 'PowerPoint', level: 'advanced' as const, category: '사무' },
    { id: 's3', name: '러시아어', level: 'expert' as const, category: '언어' },
  ],
  awards: [],
  certificates: [
    { id: 'c1', name: 'TOPIK 5급', issuer: '국립국제교육원', date: '2024-05' },
    { id: 'c2', name: '컴퓨터활용능력 2급', issuer: '대한상공회의소', date: '2024-02' },
  ],
  projects: [], volunteer: [], publications: [],
};

// The Korean form lists skill levels in English, so the front sheet shows certificates only.
const sheets: { layoutId: LayoutId; themeId: ThemeId; place: string }[] = [
  { layoutId: 'sidebar', themeId: 'teal', place: 'scene-back' },
  { layoutId: 'modern', themeId: 'indigo', place: 'scene-middle' },
  { layoutId: 'korean', themeId: 'slate', place: 'scene-front' },
];

/** Three real templates standing in space. They turn with the mouse anywhere in the hero. */
export function ResumeScene({ label }: { label: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = ref.current;
    const hero = scene?.closest('section');
    if (!scene || !hero) return;
    const turn = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const box = hero.getBoundingClientRect();
      scene.style.setProperty('--ry', `${((event.clientX - box.left) / box.width - 0.5) * 26}deg`);
      scene.style.setProperty('--rx', `${-((event.clientY - box.top) / box.height - 0.5) * 16}deg`);
    };
    const reset = () => {
      scene.style.removeProperty('--ry');
      scene.style.removeProperty('--rx');
    };
    hero.addEventListener('pointermove', turn);
    hero.addEventListener('pointerleave', reset);
    return () => {
      hero.removeEventListener('pointermove', turn);
      hero.removeEventListener('pointerleave', reset);
    };
  }, []);

  return (
    <div ref={ref} className="scene" role="img" aria-label={label}>
      <div className="scene-stage" aria-hidden="true" lang="ko">
        {sheets.map((sheet) => (
          <div key={sheet.layoutId} className={`scene-sheet ${sheet.place}`}>
            <div className="scene-paper">
              <ResumePreview {...sample} skills={sheet.layoutId === 'korean' ? [] : sample.skills} layoutId={sheet.layoutId} themeId={sheet.themeId} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

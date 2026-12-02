interface ExperiencePoint {
  label: string;
  labelEn: string;
  description?: string;
}

export interface ExperienceStage {
  id: string;
  title: string;
  english: string;
  points: [ExperiencePoint, ExperiencePoint];
}

export const stages: ExperienceStage[] = [
  {
    id: 'education', title: '学习经历', english: 'Education',
    points: [
      { label: '研究生', labelEn: 'Graduate studies' },
      { label: '本科', labelEn: 'Undergraduate studies' },
    ],
  },
  {
    id: 'internships', title: '实习经历', english: 'Internships',
    points: [
      { label: '第一段实习', labelEn: 'First internship' },
      { label: '第二段实习', labelEn: 'Second internship' },
    ],
  },
  {
    id: 'project-experience', title: '项目经历', english: 'Project experience',
    points: [
      { label: '项目一', labelEn: 'First project' },
      { label: '项目二', labelEn: 'Second project' },
    ],
  },
];

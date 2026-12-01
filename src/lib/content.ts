import { getCollection, type CollectionEntry } from 'astro:content';

type PublicEntry = CollectionEntry<'projects'> | CollectionEntry<'writing'>;

function newestFirst(a: PublicEntry, b: PublicEntry): number {
  return b.data.date.getTime() - a.data.date.getTime() || a.id.localeCompare(b.id, 'en');
}

export async function getProjects() {
  const projects = await getCollection('projects');
  return projects.sort(newestFirst);
}

export async function getFeaturedProjects() {
  const projects = await getProjects();
  return projects.filter((project) => project.data.featured);
}

export async function getPosts() {
  const posts = await getCollection('writing');
  return posts.sort(newestFirst);
}

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

export function formatDate(date: Date): string {
  return dateFormatter.format(date);
}

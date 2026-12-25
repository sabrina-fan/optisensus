import type { ImageCreationController } from './use-image-creation-workspace.ts'
import styles from './ImageCreation.module.css'

type Notice = { testId: string; text: string }

function noticesOf(controller: ImageCreationController): Notice[] {
  const notices: Notice[] = []
  if (controller.projectsLoading) {
    notices.push({ testId: 'image-projects-loading', text: '正在加载工作空间项目…' })
  }
  if (controller.projectsError)
    notices.push({ testId: 'image-projects-error', text: controller.projectsError })
  if (controller.capabilitiesError) {
    notices.push({ testId: 'image-capabilities-error', text: controller.capabilitiesError })
  }
  if (controller.assetsError) notices.push({ testId: 'image-assets-error', text: controller.assetsError })
  if (!controller.projectsLoading && controller.projects.length === 0) {
    notices.push({ testId: 'image-projects-empty', text: '当前工作空间暂无项目，请先创建项目。' })
  }
  return notices
}

export function ImageCreationNotices({ controller }: { controller: ImageCreationController }) {
  const notices = noticesOf(controller)
  if (notices.length === 0) return null
  return (
    <div>
      {notices.map((notice) => (
        <p
          key={notice.testId}
          className={notice.testId.endsWith('loading') ? styles.notice : styles.errorBanner}
          data-testid={notice.testId}
        >
          {notice.text}
        </p>
      ))}
    </div>
  )
}

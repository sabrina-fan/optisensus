'use client'

import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'

import {
  GraphConnectionForm,
  GraphDeleteFeedback,
  GraphEdgeMediaLists,
  GraphNodeList,
} from './GraphParts.tsx'
import { PanelHeader, PanelHint } from './PanelChrome.tsx'
import { useGraphPanel, type GraphPanelProps } from './use-graph-panel.ts'
import styles from './GraphPanel.module.css'

export function GraphPanel(props: GraphPanelProps) {
  const panel = useGraphPanel(props)
  const document = props.document
  return (
    <section className={styles.panel} data-testid="graph-panel">
      <WorkspaceLayout
        variant="canvas"
        label="节点与连线"
        toolbar={
          <>
            <PanelHeader
              title="节点与端口"
              meta={
                <span
                  data-testid="graph-summary"
                  data-nodes={document.nodes.length}
                  data-edges={document.edges.length}
                  data-media={document.media.length}
                >
                  节点 {document.nodes.length} · 连线 {document.edges.length} · 媒体 {document.media.length}
                </span>
              }
            />
            <PanelHint>
              仅允许媒体类型兼容的连线；拒绝自连、重复连接、分组与配置互连。删除节点时仍被其它节点引用的原片与素材引用继续保留。
            </PanelHint>
            <div>
              <GraphConnectionForm
                fromValue={panel.fromValue}
                toValue={panel.toValue}
                sourceOptions={panel.sourceOptions}
                targetOptions={panel.targetOptions}
                feedback={panel.connectFeedback}
                onFromChange={panel.setFromValue}
                onToChange={panel.setToValue}
                onConnect={panel.handleConnect}
              />
              <GraphDeleteFeedback feedback={panel.deleteFeedback} />
            </div>
          </>
        }
      >
        <div className={styles.columns}>
          <GraphNodeList
            document={document}
            splitting={panel.splitting}
            splitFeedback={panel.splitFeedback}
            onDelete={panel.handleDelete}
            onSplit={(node) => void panel.handleSplit(node)}
          />
          <GraphEdgeMediaLists document={document} onDisconnect={panel.handleDisconnect} />
        </div>
      </WorkspaceLayout>
    </section>
  )
}

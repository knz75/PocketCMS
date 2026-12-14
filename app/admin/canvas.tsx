"use client";
import { __ } from "@/core/i18n/admin";
import { useCallback, useMemo, useEffect, useRef } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  useNodesState,
  type Node,
  type Edge,
  type NodeProps, type ReactFlowInstance } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { inHandle, outHandle, type CanvasEdge, type CanvasNode } from "@/core/canvas";

type BlockNode = Node<{ block: CanvasNode }, "block">;

const PORT_GAP = 22;
const PORT_TOP = 52;

function BlockCube({ data }: NodeProps<BlockNode>) {
  const b = data.block;
  const ports = Math.max(b.publishes.length, b.subscribes.length);
  return (
    <div className={`cube st-${b.status} ${b.stub ? "stub" : ""}`} style={{ minHeight: PORT_TOP + ports * PORT_GAP + 8 }}>
      <div className="cube-title">{__(b.title)}</div>
      <div className="cube-status">
        {b.stub ? __("заглушка") : b.status}
        {b.aiOff && <span className="cube-ai" title={__("ИИ не подключён - блок работает вручную")}>{" "}{__("· без ИИ")}</span>}
      </div>
      {b.subscribes.map((ev, i) => (
        <div key={`in-${ev}`}>
          <Handle id={inHandle(ev)} type="target" position={Position.Left} style={{ top: PORT_TOP + i * PORT_GAP }} />
          <span className="port in" style={{ top: PORT_TOP + i * PORT_GAP - 8 }}>
            {ev}
          </span>
        </div>
      ))}
      {b.publishes.map((ev, i) => (
        <div key={`out-${ev}`}>
          <Handle id={outHandle(ev)} type="source" position={Position.Right} style={{ top: PORT_TOP + i * PORT_GAP }} />
          <span className="port out" style={{ top: PORT_TOP + i * PORT_GAP - 8 }}>
            {ev}
          </span>
        </div>
      ))}
    </div>
  );
}

const nodeTypes = { block: BlockCube };

export default function Canvas({ nodes, edges, onOpen }: { nodes: CanvasNode[]; edges: CanvasEdge[]; onOpen: (b: CanvasNode) => void }) {
  const initialNodes = useMemo<BlockNode[]>(
    () => nodes.map((b) => ({ id: b.id, type: "block", position: b.position, data: { block: b } })),
    [nodes]
  );
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState(initialNodes);
  // Блок подключили или выключили - схема приходит заново. Уже стоящие кубики остаются на своих местах.
  // Новый блок может встать за краем видимой области - тогда подгоняем масштаб, чтобы было видно все блоки.
  const flow = useRef<ReactFlowInstance<BlockNode, Edge> | null>(null);
  const known = useRef(new Set(initialNodes.map((n) => n.id)));
  useEffect(() => {
    const added = initialNodes.filter((n) => !known.current.has(n.id)).map((n) => n.id);
    known.current = new Set(initialNodes.map((n) => n.id));
    setRfNodes((cur) =>
      initialNodes.map((n) => {
        const old = cur.find((c) => c.id === n.id);
        return old ? { ...old, data: n.data } : n;
      })
    );
    // fitView учитывает только блоки, у которых уже известен размер - ждём, пока новый блок отрисуется.
    if (added.length) {
      let tries = 0;
      const fit = () => {
        const f = flow.current;
        const ready = !!f && added.every((id) => f.getInternalNode(id)?.measured?.width);
        if (ready || ++tries > 30) f?.fitView({ padding: 0.3, maxZoom: 1.2, minZoom: 0.1 });
        else setTimeout(fit, 50);
      };
      setTimeout(fit, 50);
    }
  }, [initialNodes, setRfNodes]);

  // Связи только из манифестов (core/canvas). Руками не создаются: connectable=false.
  const rfEdges = useMemo<Edge[]>(
    () =>
      edges.map((e) => {
        const dim = nodes.find((n) => n.id === e.target)?.status !== "active" || nodes.find((n) => n.id === e.source)?.status !== "active";
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
          animated: !dim,
          style: dim ? { strokeDasharray: "4 4", opacity: 0.5 } : undefined,
          markerEnd: { type: MarkerType.ArrowClosed },
        };
      }),
    [edges, nodes]
  );

  const onDragStop = useCallback((_: unknown, n: Node) => {
    fetch(`/api/blocks/${n.id}/position`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(n.position),
    });
  }, []);

  return (
    <div className="canvas">
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={onDragStop}
        onNodeClick={(_, n) => onOpen((n as BlockNode).data.block)}
        nodesConnectable={false}
        edgesFocusable={false}
        onInit={(i) => (flow.current = i)}
        minZoom={0.1}
        fitView
        fitViewOptions={{ padding: 0.3, maxZoom: 1.2 }}
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

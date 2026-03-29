import { useEffect, useMemo, useState } from "react";
import dagre from "dagre";
import {
  Background,
  Controls,
  Edge,
  Handle,
  MarkerType,
  Node,
  NodeProps,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState
} from "@xyflow/react";

export type ActionGraphNodePayload = {
  id: string;
  type: "speaker" | "action_item" | "doer" | "project";
  label: string;
  meta: string[];
  proof: Array<{
    utteranceIndex: number;
    excerpt: string;
    speaker: number;
    speakerName: string | null;
    assignmentType: string;
  }>;
  data: Record<string, unknown>;
};

export type ActionGraphEdgePayload = {
  id: string;
  source: string;
  target: string;
  type: "said" | "assigned_to" | "reported_to" | "grouped_into";
  label: string;
  proof: Array<{
    utteranceIndex: number;
    excerpt: string;
    speaker: number;
    speakerName: string | null;
    assignmentType: string;
  }>;
  data: Record<string, unknown>;
};

export type ActionGraphPayload = {
  nodes: ActionGraphNodePayload[];
  edges: ActionGraphEdgePayload[];
};

type FlowData = {
  label: string;
  meta: string[];
  kind: ActionGraphNodePayload["type"];
};

const nodeWidth = 250;
const nodeHeight = 138;

function InsightNode({ data }: NodeProps) {
  const value = data as FlowData;

  return (
    <div className={`flow-node flow-node-${value.kind}`}>
      <Handle type="target" position={Position.Top} />
      <div className="flow-node-title">{value.label}</div>
      <div className="flow-node-meta">
        {value.meta.map((item) => (
          <span key={item}>{item}</span>
        ))}
      </div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = {
  insightNode: InsightNode
};

function buildLayout(graph: ActionGraphPayload) {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({
    rankdir: "LR",
    nodesep: 34,
    ranksep: 92,
    marginx: 24,
    marginy: 24
  });

  const nodes: Node<FlowData>[] = graph.nodes.map((node) => {
    dagreGraph.setNode(node.id, { width: nodeWidth, height: nodeHeight });

    return {
      id: node.id,
      type: "insightNode",
      position: { x: 0, y: 0 },
      data: {
        label: node.label,
        meta: node.meta,
        kind: node.type
      }
    };
  });

  const edges: Edge[] = graph.edges.map((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.label,
      type: "smoothstep",
      markerEnd: { type: MarkerType.ArrowClosed }
    };
  });

  dagre.layout(dagreGraph);

  return {
    nodes: nodes.map((node) => {
      const position = dagreGraph.node(node.id);

      return {
        ...node,
        position: {
          x: position.x - nodeWidth / 2,
          y: position.y - nodeHeight / 2
        }
      };
    }),
    edges
  };
}

function renderProof(
  proof: Array<{
    utteranceIndex: number;
    excerpt: string;
    speaker: number;
    speakerName: string | null;
    assignmentType: string;
  }>
) {
  if (proof.length === 0) {
    return <div className="empty-state">No proof attached.</div>;
  }

  return (
    <div className="proof-list">
      {proof.map((item) => (
        <article key={`${item.utteranceIndex}-${item.speaker}-${item.excerpt}`} className="proof-card">
          <strong>
            Utterance {item.utteranceIndex} | Speaker {item.speaker}
            {item.speakerName ? ` (${item.speakerName})` : ""}
          </strong>
          <p>{item.excerpt}</p>
        </article>
      ))}
    </div>
  );
}

export function ActionGraphPanel({
  graph,
  emptyMessage
}: {
  graph: ActionGraphPayload | null;
  emptyMessage: string;
}) {
  const layout = useMemo(() => buildLayout(graph ?? { nodes: [], edges: [] }), [graph]);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FlowData>>(layout.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(layout.edges);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  useEffect(() => {
    setNodes(layout.nodes);
    setEdges(layout.edges);
  }, [layout, setEdges, setNodes]);

  const selectedNode = graph?.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const selectedEdge = graph?.edges.find((edge) => edge.id === selectedEdgeId) ?? null;

  if (!graph || graph.nodes.length === 0) {
    return <div className="empty-state">{emptyMessage}</div>;
  }

  return (
    <div className="action-graph-layout">
      <div className="graph-shell action-graph-shell">
        <ReactFlow<Node<FlowData>, Edge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          fitView
          onNodeClick={(_event, node) => {
            setSelectedNodeId(node.id);
            setSelectedEdgeId(null);
          }}
          onEdgeClick={(_event, edge) => {
            setSelectedEdgeId(edge.id);
            setSelectedNodeId(null);
          }}
        >
          <Background gap={20} size={1} color="#d9d9ce" />
          <Controls />
        </ReactFlow>
      </div>

      <aside className="panel graph-proof-panel">
        {selectedNode ? (
          <>
            <h4>{selectedNode.label}</h4>
            <div className="identity-fields">
              {selectedNode.meta.map((item) => (
                <span key={item}>{item}</span>
              ))}
            </div>
            <pre className="graph-data-block">{JSON.stringify(selectedNode.data, null, 2)}</pre>
            {renderProof(selectedNode.proof)}
          </>
        ) : selectedEdge ? (
          <>
            <h4>{selectedEdge.label}</h4>
            <div className="identity-fields">
              <span>{selectedEdge.source}</span>
              <span>{selectedEdge.target}</span>
            </div>
            <pre className="graph-data-block">{JSON.stringify(selectedEdge.data, null, 2)}</pre>
            {renderProof(selectedEdge.proof)}
          </>
        ) : (
          <div className="empty-state">Select a node or edge to inspect proof.</div>
        )}
      </aside>
    </div>
  );
}

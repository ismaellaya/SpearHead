export interface GraphNode {
  id: string;
  label: string;
  name: string;
  color: string;
  properties: Record<string, unknown>;
  x?: number;
  y?: number;
  [key: string]: unknown;
}

export interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
  type: string;
}

export interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

export const NODE_COLORS: Record<string, string> = {
  Person: '#ff5555',
  Website: '#33ffff',
  Email: '#ff8888',
  Company: '#dd66ff',
  Education: '#eebbff',
  Location: '#00c410',
  Topic: '#ffe033',
  Username: '#ffaa00',
  Unknown: '#aaaaaa',
};

export type AnnotationStatus = 'confirmed' | 'false_positive' | 'needs_review' | null;

export const ANNOTATION_COLORS: Record<string, string> = {
  confirmed: '#00ff88',
  false_positive: '#ff4444',
  needs_review: '#ffaa00',
};

export const ANNOTATION_LABELS: Record<string, string> = {
  confirmed: 'Confirmed',
  false_positive: 'False Positive',
  needs_review: 'Needs Review',
};

export const PREDEFINED_QUERIES = [
  {
    name: "Full Graph",
    query: "MATCH (n)-[r]->(m) RETURN n,r,m LIMIT 500",
    description: "Show the complete OSINT graph structure",
  },
  {
    name: "Professional Network",
    query: "MATCH (p:Person)-[r:WORKS_AT]->(c:Company) RETURN p,r,c",
    description: "Map targets to their workplaces",
  },
  {
    name: "Interests & Topics",
    query: "MATCH (p:Person)-[r:INTERESTED_IN]->(t:Topic) RETURN p,r,t",
    description: "Visualize psychological profile interests",
  },
  {
    name: "Digital Footprint",
    query: "MATCH (p:Person)-[r:HAS_USERNAME|REGISTERED_ON]->(n) OPTIONAL MATCH (n)-[r2:ON_PLATFORM]->(w:Website) RETURN p,r,n,r2,w",
    description: "Show registered accounts and websites",
  },
  {
    name: "Education Background",
    query: "MATCH (p:Person)-[r]->(e:Education) RETURN p,r,e",
    description: "Academic history and university connections",
  },
  {
    name: "Contact Information",
    query: "MATCH (p:Person)-[r:HAS_EMAIL]->(e:Email) RETURN p,r,e",
    description: "Emails linked to targets",
  },
  {
    name: "Infrastructure Map",
    query: "MATCH (n)-[r:HOSTED_BY|REGISTERED_BY|USES_SERVICE|ISSUED_BY]->(m) RETURN n,r,m",
    description: "Domain hosting, registrar and service providers",
  },
  {
    name: "DNS & Email Providers",
    query: "MATCH (n)-[r:USES_SERVICE]->(m) RETURN n,r,m",
    description: "Email and external service dependencies",
  },
];

\# Krikbuzz Live – System Architecture



\## 1. Overview



Krikbuzz Live is a real-time cricket match centre that provides live scores, innings analytics, AI commentary, match predictions and moderated fan interaction.



\## 2. Technology Stack



\- Frontend: React

\- Backend: Node.js

\- Real-time communication: WebSockets

\- Testing: Node.js test runner

\- Deployment: Railway

\- Version control: GitHub



\## 3. Architecture Diagram



```mermaid

graph TD

&#x20;   A\[User] --> B\[React Frontend]

&#x20;   B --> C\[Node.js Backend]

&#x20;   C --> D\[Cricket Data Service]

&#x20;   C --> E\[AI Commentary]

&#x20;   C --> F\[Prediction Engine]

&#x20;   C --> G\[Chat Moderation]

&#x20;   C --> H\[Innings Analytics]

&#x20;   C --> B

```



\## 4. Data Model



\### Match

\- Match identifier

\- Teams

\- Match status

\- Scorecard



\### Innings

\- Runs

\- Wickets

\- Overs

\- Boundary runs

\- Dot balls



\### Ball Event

\- Runs scored

\- Batter runs

\- Legal delivery status

\- Boundary information



\### Chat Message

\- User information

\- Message content

\- Moderation status



\## 5. Data Flow



1\. The backend receives cricket match data.

2\. Match information is processed into scorecards.

3\. Innings analytics are calculated.

4\. The frontend displays the updated information.

5\. WebSockets support real-time communication.



\## 6. Design Decisions and Trade-offs



\- React provides reusable and interactive UI components.

\- Node.js supports asynchronous request processing.

\- WebSockets enable real-time updates but require connection management.

\- Modular analytics functions simplify testing and maintenance.

\- AI-generated commentary enhances engagement but depends on external service availability.



\## 7. Testing



Automated tests cover application functionality, API contracts and innings analytics, including edge cases.



\## 8. Deployment



The application is deployed using Railway and maintained through the GitHub repository.


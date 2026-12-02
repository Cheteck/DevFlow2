import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Badge } from './components/data-display/Badge.js';
import { Progress } from './components/data-display/Progress.js';
import { Alert } from './components/feedback/Alert.js';
import { Spinner } from './components/feedback/Spinner.js';
import {
  Button,
  Checkbox,
  FormField,
  IconButton,
  Input,
  Select,
  Switch,
  Textarea,
} from './components/forms/index.js';
import { Container } from './components/layout/Container.js';
import { Card } from './components/surfaces/Card.js';
import { Modal } from './components/surfaces/Modal.js';
import { Label } from './components/typography/Label.js';
import { ThemeProvider } from './themes/index.js';

/**
 * Régressions visuelles au niveau du balisage rendu : chaque galerie fige
 * les classes de variantes et les attributs ARIA produits par les composants.
 * Les styles themselves sont couverts par styles.test.ts.
 */
describe('visual regression galleries', () => {
  it('forms — variants and states', () => {
    const html = renderToStaticMarkup(
      <div data-ui-theme="light">
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
        <Button variant="link">Link</Button>
        <Button size="sm">Small</Button>
        <Button loading>Loading</Button>
        <IconButton label="Close">×</IconButton>
        <Input id="v-email" label="Email" hint="Work address" />
        <Input id="v-email-error" label="Email" error="Invalid email" />
        <Textarea id="v-bio" label="Bio" rows={3} />
        <Select
          id="v-country"
          label="Country"
          options={[
            { value: 'fr', label: 'France' },
            { value: 'be', label: 'Belgique' },
          ]}
        />
        <Checkbox id="v-terms" label="Accept terms" />
        <Checkbox id="v-all" label="Select all" indeterminate />
        <Switch id="v-dark" label="Dark mode" checked />
        <FormField id="v-name" label="Name" hint="Full name" error="Required">
          <Input />
        </FormField>
      </div>,
    );
    expect(html).toMatchSnapshot();
  });

  it('layout and surfaces', () => {
    const html = renderToStaticMarkup(
      <div data-ui-theme="light">
        <Container size="md">Content</Container>
        <Card elevation={2} padding="lg">
          Card body
        </Card>
        <Modal open title="Confirm" description="Are you sure?">
          Modal body
        </Modal>
      </div>,
    );
    expect(html).toMatchSnapshot();
  });

  it('feedback and data display', () => {
    const html = renderToStaticMarkup(
      <div data-ui-theme="light">
        <Alert tone="info" title="Saved">Changes are live.</Alert>
        <Alert tone="danger" title="Failed">Retry later.</Alert>
        <Spinner label="Loading" />
        <Spinner decorative />
        <Badge tone="success">Active</Badge>
        <Badge tone="danger">Blocked</Badge>
        <Badge dot label="Notifications" />
        <Progress label="Upload" value={35} max={100} />
        <Progress label="Loading" indeterminate />
        <Label htmlFor="v-label" required>Email</Label>
      </div>,
    );
    expect(html).toMatchSnapshot();
  });

  it('dark theme injects its token overlay', () => {
    const html = renderToStaticMarkup(
      <ThemeProvider variant="ijideals" mode="dark">
        <Button>Continue</Button>
      </ThemeProvider>,
    );
    expect(html).toMatchSnapshot();
  });
});

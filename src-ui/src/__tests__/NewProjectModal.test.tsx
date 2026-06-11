/**
 * @vitest-environment jsdom
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

const createProjectMock = vi.fn();
const createProjectLayoutMock = vi.fn();
const validateDirectoryMock = vi.fn();
const setProjectMock = vi.fn();
const onCloseMock = vi.fn();

vi.mock('@stallion-ai/sdk', () => ({
  useCreateProjectMutation: () => ({
    isPending: false,
    mutateAsync: createProjectMock,
  }),
  useCreateProjectLayoutMutation: () => ({
    isPending: false,
    mutateAsync: createProjectLayoutMock,
  }),
  useFileSystemBrowseQuery: () => ({
    refetch: validateDirectoryMock,
  }),
  useTemplatesQuery: () => ({
    data: [],
  }),
}));

vi.mock('../contexts/ApiBaseContext', () => ({
  useApiBase: () => ({
    apiBase: 'http://localhost:3000',
  }),
}));

vi.mock('../contexts/NavigationContext', () => ({
  useNavigation: () => ({
    setProject: setProjectMock,
  }),
}));

vi.mock('../components/PathAutocomplete', () => ({
  PathAutocomplete: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
  }) => (
    <input
      aria-label="Working Directory"
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

import { NewProjectModal } from '../components/NewProjectModal';

describe('NewProjectModal', () => {
  test('creates a project from a name alone — no working directory required', async () => {
    createProjectMock.mockReset();
    createProjectLayoutMock.mockReset();
    setProjectMock.mockReset();
    onCloseMock.mockReset();
    createProjectMock.mockResolvedValue({ slug: 'weekend-plans' });

    render(<NewProjectModal isOpen onClose={onCloseMock} />);

    // Working directory is framed as a later, optional step.
    expect(screen.queryByText('Working directory first')).toBeNull();

    fireEvent.change(screen.getByPlaceholderText('My Project'), {
      target: { value: 'Weekend Plans' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(createProjectMock).toHaveBeenCalledWith({
        name: 'Weekend Plans',
        slug: 'weekend-plans',
        icon: undefined,
        description: undefined,
        workingDirectory: undefined,
      });
    });

    expect(createProjectLayoutMock).not.toHaveBeenCalled();
    expect(setProjectMock).toHaveBeenCalledWith('weekend-plans');
    expect(onCloseMock).toHaveBeenCalled();
  });

  test('creates the built-in coding layout with the canonical slug', async () => {
    createProjectMock.mockResolvedValue({ slug: 'my-project' });
    createProjectLayoutMock.mockResolvedValue({});
    validateDirectoryMock.mockResolvedValue({ error: null });

    render(<NewProjectModal isOpen onClose={onCloseMock} />);

    fireEvent.change(screen.getByPlaceholderText('My Project'), {
      target: { value: 'My Project' },
    });
    fireEvent.change(screen.getByLabelText('Working Directory'), {
      target: { value: '/tmp/my-project' },
    });
    fireEvent.click(
      screen.getByLabelText('Add the default coding layout for this directory'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(createProjectMock).toHaveBeenCalledWith({
        name: 'My Project',
        slug: 'my-project',
        icon: undefined,
        description: undefined,
        workingDirectory: '/tmp/my-project',
      });
    });

    expect(createProjectLayoutMock).toHaveBeenCalledWith({
      projectSlug: 'my-project',
      type: 'coding',
      name: 'Coding',
      slug: 'coding',
      icon: '🔧',
      config: { workingDirectory: '/tmp/my-project' },
    });
    expect(setProjectMock).toHaveBeenCalledWith('my-project');
    expect(onCloseMock).toHaveBeenCalled();
  });

  test('derives the project name from the working directory until edited', async () => {
    validateDirectoryMock.mockResolvedValue({
      error: null,
      data: { entries: [{ name: 'public', isDirectory: true }] },
    });

    render(<NewProjectModal isOpen onClose={onCloseMock} />);

    fireEvent.change(screen.getByLabelText('Working Directory'), {
      target: { value: '/tmp/launch-pad' },
    });

    await waitFor(() => {
      const nameInput = screen.getByPlaceholderText(
        'My Project',
      ) as HTMLInputElement;
      expect(nameInput.value).toBe('Launch Pad');
    });
  });
});

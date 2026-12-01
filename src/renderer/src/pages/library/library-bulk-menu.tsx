import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import {
  EyeClosedIcon,
  EyeIcon,
  HeartIcon,
  KebabHorizontalIcon,
  TrashIcon,
} from "@primer/octicons-react";
import {
  LIBRARY_DROPDOWN_COLLISION_PADDING,
  LIBRARY_DROPDOWN_SIDE_OFFSET,
} from "./library-dropdown";
import { useCloseOnLibraryScroll } from "./use-close-on-library-scroll";
import "./library-toolbar-menu.scss";

interface LibraryBulkMenuProps {
  count: number;
  isHiddenView: boolean;
  isBusy: boolean;
  onHide: () => void;
  onUnhide: () => void;
  onFavorite: () => void;
  onRemove: () => void;
}

export function LibraryBulkMenu({
  count,
  isHiddenView,
  isBusy,
  onHide,
  onUnhide,
  onFavorite,
  onRemove,
}: Readonly<LibraryBulkMenuProps>) {
  const [open, setOpen] = useCloseOnLibraryScroll();
  const disabled = count === 0 || isBusy;

  return (
    <DropdownMenuPrimitive.Root
      modal={false}
      open={open}
      onOpenChange={setOpen}
    >
      <DropdownMenuPrimitive.Trigger asChild>
        <button
          type="button"
          className="library-toolbar-menu__trigger"
          aria-label="Bulk actions for the games shown"
          disabled={disabled}
        >
          <KebabHorizontalIcon size={16} />
          <span>{isBusy ? "Working…" : `Bulk (${count})`}</span>
        </button>
      </DropdownMenuPrimitive.Trigger>

      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align="end"
          sideOffset={LIBRARY_DROPDOWN_SIDE_OFFSET}
          collisionPadding={LIBRARY_DROPDOWN_COLLISION_PADDING}
          className="library-toolbar-menu__content"
        >
          <DropdownMenuPrimitive.Label className="library-toolbar-menu__label">
            {isHiddenView
              ? "Restore visible games"
              : "Apply to all games shown"}
          </DropdownMenuPrimitive.Label>

          {!isHiddenView && (
            <DropdownMenuPrimitive.Item
              className="library-toolbar-menu__item"
              disabled={disabled}
              onSelect={onHide}
            >
              <EyeClosedIcon size={14} />
              <span className="library-toolbar-menu__item-label">
                Hide from the library
              </span>
            </DropdownMenuPrimitive.Item>
          )}

          {isHiddenView && (
            <DropdownMenuPrimitive.Item
              className="library-toolbar-menu__item"
              disabled={disabled}
              onSelect={onUnhide}
            >
              <EyeIcon size={14} />
              <span className="library-toolbar-menu__item-label">
                Unhide all shown
              </span>
            </DropdownMenuPrimitive.Item>
          )}

          <DropdownMenuPrimitive.Item
            className="library-toolbar-menu__item"
            disabled={disabled}
            onSelect={onFavorite}
          >
            <HeartIcon size={14} />
            <span className="library-toolbar-menu__item-label">
              Add shown to favorites
            </span>
          </DropdownMenuPrimitive.Item>

          <DropdownMenuPrimitive.Separator className="library-toolbar-menu__separator" />

          <DropdownMenuPrimitive.Item
            className="library-toolbar-menu__item library-toolbar-menu__item--muted"
            disabled={disabled}
            onSelect={onRemove}
          >
            <TrashIcon size={14} />
            <span className="library-toolbar-menu__item-label">
              Remove from library only
            </span>
          </DropdownMenuPrimitive.Item>
          <p className="library-toolbar-menu__label">
            Removing never uninstalls or deletes game files.
          </p>
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

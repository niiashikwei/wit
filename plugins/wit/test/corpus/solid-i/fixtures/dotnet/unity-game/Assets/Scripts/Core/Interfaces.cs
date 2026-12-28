using UnityEngine;

namespace Arena.Core
{
    public interface IDamageable
    {
        float Health { get; }
        void TakeDamage(float amount, GameObject source);
        void Heal(float amount);
        void Kill();
    }

    public interface IInteractable
    {
        string Prompt { get; }
        bool CanInteract(GameObject actor);
        void Interact(GameObject actor);
        void OnFocus();
        void OnBlur();
    }

    public interface ISaveable
    {
        string SaveKey { get; }
        string Capture();
        void Restore(string state);
    }

    public interface IWeapon
    {
        void Fire(Vector3 origin, Vector3 direction);
        void Reload();
        void AltFire(Vector3 origin, Vector3 direction);
        int Ammo { get; }
    }

    public interface IAudioService
    {
        void PlaySfx(string clip, Vector3 at);
        void PlayMusic(string track, float fade);
        void StopMusic(float fade);
        void SetMasterVolume(float volume);
    }

    public interface IInputProvider
    {
        Vector2 Move();
        Vector2 Look();
        bool Jump();
        bool Fire();
        void Rumble(float strength, float seconds);
    }
}

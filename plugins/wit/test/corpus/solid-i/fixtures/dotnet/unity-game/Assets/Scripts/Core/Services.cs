using UnityEngine;

namespace Arena.Core
{
    public class FmodAudioService : IAudioService
    {
        public void PlaySfx(string clip, Vector3 at) => FMODUnity.RuntimeManager.PlayOneShot($"event:/sfx/{clip}", at);

        public void PlayMusic(string track, float fade)
        {
            throw new System.NotImplementedException();
        }

        public void StopMusic(float fade)
        {
            throw new System.NotImplementedException();
        }

        public void SetMasterVolume(float volume) => FMODUnity.RuntimeManager.GetBus("bus:/").setVolume(volume);
    }

    public class UnityAudioService : IAudioService
    {
        private readonly AudioSource _music;

        public UnityAudioService(AudioSource music) => _music = music;

        public void PlaySfx(string clip, Vector3 at) => AudioSource.PlayClipAtPoint(Resources.Load<AudioClip>(clip), at);

        public void PlayMusic(string track, float fade)
        {
            _music.clip = Resources.Load<AudioClip>(track);
            _music.Play();
        }

        public void StopMusic(float fade) => _music.Stop();

        public void SetMasterVolume(float volume) => AudioListener.volume = volume;
    }

    public class SilentAudioService : IAudioService
    {
        public void PlaySfx(string clip, Vector3 at) { }
        public void PlayMusic(string track, float fade) { }
        public void StopMusic(float fade) { }
        public void SetMasterVolume(float volume) { }
    }

    public class KeyboardMouseInput : IInputProvider
    {
        public Vector2 Move() => new(Input.GetAxis("Horizontal"), Input.GetAxis("Vertical"));
        public Vector2 Look() => new(Input.GetAxis("Mouse X"), Input.GetAxis("Mouse Y"));
        public bool Jump() => Input.GetButtonDown("Jump");
        public bool Fire() => Input.GetButton("Fire1");
        public void Rumble(float strength, float seconds) { }
    }

    public class TouchInput : IInputProvider
    {
        private readonly VirtualJoystick _left;
        private readonly VirtualJoystick _right;

        public TouchInput(VirtualJoystick left, VirtualJoystick right)
        {
            _left = left;
            _right = right;
        }

        public Vector2 Move() => _left.Value;
        public Vector2 Look() => _right.Value;
        public bool Jump() => _right.DoubleTapped;
        public bool Fire() => _right.Held;
        public void Rumble(float strength, float seconds) => Handheld.Vibrate();
    }
}
